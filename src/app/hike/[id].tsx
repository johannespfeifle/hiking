import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Page } from '../../components/Page';
import { Text } from '../../components/Text';
import { ElevationProfile } from '../../components/ElevationProfile';
import { attempt, Button, confirmDelete, Empty, Field, Stats, styles } from '../../components/ui';
import { store, useStore } from '../../data';
import { formatBattery, formatDate, formatDistance, formatDuration, formatHeight } from '../../lib/format';
import { shareHike } from '../../services/files';
import { getMap, setMap } from '../../services/mapState';
import { nameHike } from '../../services/names';
import { useUnsaved } from '../../services/useUnsaved';

export default function HikeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const hike = useStore((s) => s.getHike(id), id);
  const points = useStore((s) => s.hikePoints(id), id);
  // The name of a new hike arrives a moment later. What is typed wins.
  const [typed, setName] = useState<string | null>(null);
  const name = typed ?? hike?.name ?? '';
  useEffect(() => void nameHike(id).catch((e) => console.warn('Name of the hike:', e)), [id]);
  const [note, setNote] = useState(hike?.note ?? '');

  const changed = !!hike && (name.trim() !== hike.name || note.trim() !== hike.note);
  const release = useUnsaved(changed);

  if (!hike) return <Empty title="Hike not found" text="It may have been deleted." />;

  const hours = hike.movingMs / 3600000;
  const battery = formatBattery(hike.batteryStart, hike.batteryEnd, (hike.endedAt ?? hike.startedAt) - hike.startedAt);
  const show = () => {
    setMap({ shown: { type: 'hike', id }, selectedPlace: null, focus: points });
    router.dismissTo('/');
  };

  return (
    <Page automaticallyAdjustKeyboardInsets>
      <Text style={styles.rowDetail}>{formatDate(hike.startedAt)}</Text>
      <Stats
        items={[
          ['Distance', formatDistance(hike.distance)],
          ['Ascent', formatHeight(hike.ascent)],
          ['Descent', formatHeight(hike.descent)],
          ['Total time', formatDuration(hike.activeMs)],
          ['Moving', formatDuration(hike.movingMs)],
          ['Moving speed', hours > 0 ? `${(hike.distance / 1000 / hours).toFixed(1)} km/h` : '–'],
          ...(battery ? [['Battery used', battery] as [string, string]] : []),
        ]}
      />
      <ElevationProfile points={points} />
      {points.length === 0 && <Text style={styles.text}>No usable GPS signal was received during this hike.</Text>}
      {points.length > 0 && (
        <View style={styles.buttons}>
          <Button title="Show on map" icon="map-outline" kind="primary" onPress={show} />
          <Button title="Export GPX" icon="share-outline" onPress={() => attempt('Export failed', () => shareHike(hike))} />
        </View>
      )}
      <Field label="Name" value={name} onChangeText={setName} returnKeyType="done" />
      <Field label="Note" value={note} onChangeText={setNote} multiline />
      <Button
        title="Save changes"
        disabled={!changed}
        onPress={() => store.saveHikeText(id, name.trim() || hike.name, note.trim())}
      />
      <Button
        title="Delete hike"
        icon="trash-outline"
        onPress={() =>
          confirmDelete('this hike', () => {
            if (getMap().shown?.id === id) setMap({ shown: null });
            release();
            router.back();
            store.deleteHike(id);
          })
        }
      />
    </Page>
  );
}
