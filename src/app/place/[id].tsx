import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Linking, Platform, Pressable, View } from 'react-native';
import { Smaller } from '../../components/Menu';
import { Page } from '../../components/Page';
import { Text } from '../../components/Text';
import { attempt, Button, Chip, colors, confirmDelete, Empty, Field, Section, styles } from '../../components/ui';
import { store, useStore } from '../../data';
import { deletePhoto, deletePlace, pickPhotos } from '../../services/files';
import { usePhotoUri } from '../../services/disk';
import { setMap } from '../../services/mapState';
import { useUnsaved } from '../../services/useUnsaved';

function Thumbnail({ file }: { file: string }) {
  const uri = usePhotoUri(file);
  return <Image source={uri ? { uri } : undefined} style={{ width: 104, height: 104, borderRadius: 8, backgroundColor: colors.line }} />;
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

  const changed = !!place && (name !== place.name || note !== place.note || (!isNew && listId !== place.listId));
  const release = useUnsaved(changed);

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
    <Page automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={isNew ? { title: 'New place' } : { title: place.name, headerRight: () => <Smaller onPress={showOnMap} /> }} />
      <Field label="Name" value={name} onChangeText={setName} autoFocus={isNew && !name} returnKeyType="done" />
      <Section title="List">
        <View style={styles.buttons}>
          {lists.map((l) => (
            <Chip key={l.id} role="radio" title={`${l.emoji} ${l.name}`} on={l.id === listId} color={l.color} onPress={() => setListId(l.id)} />
          ))}
        </View>
      </Section>
      <Field label="Note" value={note} onChangeText={setNote} multiline />
      {photos.length > 0 && (
        <Section title="Photos">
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
          <Text style={styles.small}>Press and hold a photo to delete it.</Text>
        </Section>
      )}
      <View style={styles.buttons}>
        {(isNew || changed) && <Button title="Save" kind="primary" onPress={save} />}
        {!isNew && (
          <>
            <Button title="Directions" onPress={() => attempt('Could not open maps', directions)} />
            <Button title="Add photos" onPress={() => attempt('Could not add photos', () => pickPhotos(params.id))} />
            <Button
              title="Delete"
              onPress={() =>
                confirmDelete('this place', () => {
                  setMap({ selectedPlace: null });
                  release();
                  router.back();
                  deletePlace(params.id);
                })
              }
            />
          </>
        )}
      </View>
      <Text style={styles.small} selectable>{place.lat.toFixed(5)}, {place.lng.toFixed(5)}</Text>
    </Page>
  );
}
