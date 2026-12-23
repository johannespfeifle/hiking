import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { Text } from '../../components/Text';
import { attempt, Button, colors, confirmDelete, corner, Empty, Field, styles } from '../../components/ui';
import { store, useStore } from '../../data';
import { deletePhoto, deletePlace, pickPhotos } from '../../services/files';
import { usePhotoUri } from '../../services/disk';
import { setMap } from '../../services/mapState';
import { useUnsaved } from '../../services/useUnsaved';

function Thumbnail({ file }: { file: string }) {
  const uri = usePhotoUri(file);
  return <Image source={uri ? { uri } : undefined} style={{ width: 104, height: 104, borderRadius: corner(8), backgroundColor: colors.line }} />;
}

/** Shows a saved place, or a new one at ?lat&lng when the id is "new". */
export default function PlaceScreen() {
  const params = useLocalSearchParams<{ id: string; lat?: string; lng?: string; name?: string }>();
  const isNew = params.id === 'new';
  const [place] = useState(() =>
    isNew
      ? { listId: '', name: params.name ?? '', note: '', lat: Number(params.lat), lng: Number(params.lng) }
      : store.getPlace(params.id),
  );
  const lists = useStore((s) => s.lists());
  const photos = useStore((s) => (isNew ? [] : s.photos(params.id)), params.id);
  const [name, setName] = useState(place?.name ?? '');
  const [note, setNote] = useState(place?.note ?? '');
  const [listId, setListId] = useState(place?.listId || lists[0].id);

  const release = useUnsaved(!!place && (name !== place.name || note !== place.note || (!isNew && listId !== place.listId)));

  if (!place) return <Empty title="Place not found" text="It may have been deleted." />;

  const save = () => {
    const id = store.savePlace({ ...place, listId, name: name.trim() || 'Unnamed place', note: note.trim() });
    setMap({ selectedPlace: id, candidate: null });
    release();
    router.back();
  };
  const directions = () =>
    Linking.openURL(
      Platform.OS === 'ios'
        ? `https://maps.apple.com/?daddr=${place.lat},${place.lng}`
        : `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}`,
    );
  const showOnMap = () => {
    setMap({ selectedPlace: params.id, candidate: null, focus: [place] });
    router.dismissTo('/');
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: isNew ? 'New place' : 'Place' }} />
      <Field label="Name" value={name} onChangeText={setName} autoFocus={isNew && !name} returnKeyType="done" />
      <View style={{ gap: 6 }}>
        <Text style={styles.label}>List</Text>
        <View style={styles.buttons}>
          {lists.map((l) => (
            <Pressable
              key={l.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: l.id === listId }}
              onPress={() => setListId(l.id)}
              style={[styles.button, l.id === listId && { borderColor: l.color, borderWidth: 2 }]}
            >
              <Text style={styles.text}>{l.emoji} {l.name}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Field label="Note" value={note} onChangeText={setNote} multiline />
      <Button title="Save" kind="primary" onPress={save} />

      {!isNew && (
        <>
          <Text style={styles.heading}>Photos</Text>
          <View style={styles.buttons}>
            {photos.map((p) => (
              <Pressable
                key={p.id}
                accessibilityLabel="Photo. Press and hold to delete."
                onLongPress={() => confirmDelete('this photo', () => deletePhoto(p))}
              >
                <Thumbnail file={p.file} />
              </Pressable>
            ))}
          </View>
          {photos.length > 0 && <Text style={styles.small}>Press and hold a photo to delete it.</Text>}
          <Button title="Add photos" icon="image-outline" onPress={() => attempt('Could not add photos', () => pickPhotos(params.id))} />
          <View style={styles.buttons}>
            <Button title="Show on map" icon="map-outline" onPress={showOnMap} />
            <Button title="Directions" icon="navigate-outline" onPress={() => attempt('Could not open maps', directions)} />
            <Button
              title="Delete"
              icon="trash-outline"
              onPress={() =>
                confirmDelete('this place', () => {
                  setMap({ selectedPlace: null });
                  release();
                  router.back();
                  deletePlace(params.id);
                })
              }
            />
          </View>
        </>
      )}
      <Text style={styles.small} selectable>{place.lat.toFixed(5)}, {place.lng.toFixed(5)}</Text>
    </ScrollView>
  );
}
