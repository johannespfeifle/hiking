import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Smaller } from '../../components/Menu';
import { Page } from '../../components/Page';
import { Text } from '../../components/Text';
import { ElevationProfile } from '../../components/ElevationProfile';
import { attempt, Button, confirmDelete, Empty, Field, Stats, styles } from '../../components/ui';
import { store, useStore } from '../../data';
import { formatBattery, formatDate, formatDistance, formatDuration, formatHeight } from '../../lib/format';
import { shareBatteryLog, shareHike } from '../../services/files';
import { getMap, setMap } from '../../services/mapState';
import { nameHike } from '../../services/names';
import { useShowOnMap } from '../../services/useShowOnMap';
import { useUnsaved } from '../../services/useUnsaved';

export default function HikeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const hike = useStore((s) => s.getHike(id), id);
  const points = useStore((s) => s.hikePoints(id), id);
  const measured = useStore((s) => s.powerLog(id).length > 1, id);
  // The name of a new hike arrives a moment later. What is typed wins.
  const [typed, setName] = useState<string | null>(null);
  const name = typed ?? hike?.name ?? '';
  useShowOnMap('hike', id, points);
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
      <Stack.Screen options={{ title: hike.name, headerRight: () => points.length > 0 && <Smaller onPress={show} /> }} />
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
      <Field label="Name" value={name} onChangeText={setName} returnKeyType="done" />
      <Field label="Note" value={note} onChangeText={setNote} multiline />
      <View style={styles.buttons}>
        {changed && <Button title="Save changes" kind="primary" onPress={() => store.saveHikeText(id, name.trim() || hike.name, note.trim())} />}
        {points.length > 0 && <Button title="Export GPX" onPress={() => attempt('Export failed', () => shareHike(hike))} />}
        {measured && <Button title="Share battery log" onPress={() => attempt('Export failed', () => shareBatteryLog(hike))} />}
        <Button
          title="Delete hike"
          onPress={() =>
            confirmDelete('this hike', () => {
              if (getMap().shown?.id === id) setMap({ shown: null });
              release();
              router.back();
              store.deleteHike(id);
            })
          }
        />
      </View>
    </Page>
  );
}
