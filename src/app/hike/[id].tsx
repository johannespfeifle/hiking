import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { BackButton } from '../../components/Menu';
import { Page } from '../../components/Page';
import { Text } from '../../components/Text';
import { ElevationProfile } from '../../components/ElevationProfile';
import { attempt, Button, Chip, confirmDelete, Empty, Field, Section, Stats, styles } from '../../components/ui';
import { store, useStore } from '../../data';
import { nameTitle } from '../../lib/routeNames';
import { formatBattery, formatDate, formatDistance, formatDuration, formatHeight, formatPace, formatSpeed, pausedMs, speedText, totalMs } from '../../lib/format';
import { ALL_SPORTS, SPORTS, toSport } from '../../lib/sports';
import { topSpeed } from '../../lib/track';
import type { Sport } from '../../lib/types';
import { shareBatteryLog, shareHike } from '../../services/files';
import { levelHike } from '../../services/level';
import { nameHike } from '../../services/names';
import { deleteHike } from '../../services/remove';
import { useShowOnMap } from '../../services/useShowOnMap';
import { stopEditing, useUnsaved } from '../../services/useUnsaved';

export default function HikeScreen() {
  /** `edit`: straight from the list, and back to it. */
  const { id, edit } = useLocalSearchParams<{ id: string; edit?: string }>();
  const hike = useStore((s) => s.getHike(id), id);
  const points = useStore((s) => s.hikePoints(id), id);
  const measured = useStore((s) => s.powerLog(id).length > 1, id);
  // The name of a new hike arrives a moment later. What is typed wins.
  const [typed, setName] = useState<string | null>(null);
  const name = typed ?? hike?.name ?? '';
  useShowOnMap('hike', id, points);
  useEffect(() => void nameHike(id).catch((e) => console.warn('Name of the hike:', e)), [id]);
  useEffect(() => void levelHike(id).catch((e) => console.warn('Heights of the hike:', e)), [id]);
  const [note, setNote] = useState(hike?.note ?? '');
  const [editing, setEditing] = useState(!!edit);
  const [picked, setSport] = useState<Sport | null>(null);
  const sport = picked ?? toSport(hike?.sport);

  const changed = !!hike && (name.trim() !== hike.name || note.trim() !== hike.note || sport !== toSport(hike.sport));
  const release = useUnsaved(changed);

  const leave = () => {
    release();
    router.dismissTo('/hikes');
  };

  if (!hike) return <Empty title="Hike not found" text="It may have been deleted." />;

  const total = totalMs(hike);
  const battery = formatBattery(hike.batteryStart, hike.batteryEnd, total);
  const { title } = nameTitle(hike.name, points);
  const kind = SPORTS[sport].name;

  const save = () => {
    if (changed) store.saveHikeText(id, name.trim() || hike.name, note.trim());
    store.setSport(id, sport);
    if (edit) return leave();
    setName(null);
    setEditing(false);
  };
  const cancel = () =>
    stopEditing(changed, edit ? leave : () => {
      setName(null);
      setSport(null);
      setNote(hike.note);
      setEditing(false);
    });
  const header = <Stack.Screen options={{ title: `${title}\n${sport === 'hike' || title === kind ? '' : `${kind}, `}${formatDate(hike.startedAt)}`, headerLeft: editing ? () => <BackButton onPress={cancel} /> : undefined }} />;
  if (editing) {
    return (
      <Page automaticallyAdjustKeyboardInsets>
        {header}
        <Field label="Name" value={name} onChangeText={setName} returnKeyType="done" />
        <Section title="Sport">
          <View style={styles.buttons}>
            {ALL_SPORTS.map((s) => <Chip key={s} role="radio" title={SPORTS[s].name} on={s === sport} onPress={() => setSport(s)} />)}
          </View>
        </Section>
        <Field label="Note" value={note} onChangeText={setNote} multiline />
        <View style={styles.buttons}>
          <Button title="Save" kind="primary" onPress={save} />
          <Button
            title={`Delete ${kind.toLowerCase()}`}
            onPress={() =>
              confirmDelete(`this ${kind.toLowerCase()}`, () => {
                release();
                router.back();
                deleteHike(id);
              })
            }
          />
        </View>
      </Page>
    );
  }

  return (
    <Page>
      {header}
      <Stats
        items={[
          ['Distance', formatDistance(hike.distance)],
          ['Ascent', formatHeight(hike.ascent)],
          ['Descent', formatHeight(hike.descent)],
          ['Total time', formatDuration(total)],
          ['Moving', formatDuration(hike.movingMs)],
          // Those of the button and every other stop.
          ['Paused', formatDuration(pausedMs(total, hike.movingMs))],
          // Nobody on a bike counts in minutes for a kilometre.
          sport === 'ride' ? ['Highest speed', speedText(topSpeed(points))] : ['Pace', formatPace(hike.distance, hike.movingMs)],
          ['Average moving', formatSpeed(hike.distance, hike.movingMs)],
          ['Average in total', formatSpeed(hike.distance, total)],
          ...(battery ? [['Battery used', battery] as [string, string]] : []),
        ]}
      />
      <ElevationProfile points={points} />
      {points.length === 0 && <Text style={styles.text}>No usable GPS signal was received during this {kind.toLowerCase()}.</Text>}
      {!!hike.note && <Text style={styles.text}>{hike.note}</Text>}
      <View style={styles.buttons}>
        <Button title="Edit" onPress={() => setEditing(true)} />
        {points.length > 0 && <Button title="Export GPX" onPress={() => attempt('Export failed', () => shareHike(hike))} />}
        {measured && <Button title="Share battery log" onPress={() => attempt('Export failed', () => shareBatteryLog(hike))} />}
      </View>
    </Page>
  );
}
