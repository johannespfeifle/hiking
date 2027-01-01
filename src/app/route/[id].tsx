import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Alert } from '../../components/alert';
import { RouteDays } from '../../components/RouteDays';
import { BackButton } from '../../components/Menu';
import { Page } from '../../components/Page';
import { Profile } from '../../components/Profile';
import { Text } from '../../components/Text';
import { attempt, Button, colors, confirmDelete, Empty, Field, Icon, Stats, styles } from '../../components/ui';
import { GroundLegend, WayTypes } from '../../components/WaySummary';
import { store, useStore } from '../../data';
import { dayPoints } from '../../lib/days';
import { closuresUrl, parseClosures, type Closure } from '../../lib/closures';
import { formatDate, formatDistance, formatDuration, formatHeight } from '../../lib/format';
import { inSwitzerland } from '../../lib/geo';
import { nameTitle } from '../../lib/routeNames';
import { SPORTS, timeFor, toSport } from '../../lib/sports';
import type { Pt, Route } from '../../lib/types';
import { shareRoute } from '../../services/files';
import { measureWithHeights } from '../../services/heights';
import { levelRoute } from '../../services/level';
import { setMap } from '../../services/mapState';
import { BASEMAPS, mapsToSave, toBasemap } from '../../services/mapStyles';
import { nameRoute } from '../../services/names';
import { isFollowed } from '../../services/navigation';
import { canSaveMaps, removeMap, saveMap, useSavedMaps } from '../../services/offlineMaps';
import { canRecord, lastSport } from '../../services/recording';
import { deleteRoute } from '../../services/remove';
import { getJson } from '../../services/request';
import { usePointNames } from '../../services/usePointNames';
import { useShowOnMap } from '../../services/useShowOnMap';
import { stopEditing, useUnsaved } from '../../services/useUnsaved';
import { editRoute, walk } from '../../services/walk';

/** Something to do before the walk, because it needs the internet. The circle is ticked when it is done. */
function ToDo({ title, note, done, disabled, onPress }: { title: string; note: string; done: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      aria-checked={done}
      accessibilityLabel={title}
      accessibilityHint={note}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.line, pressed && { opacity: 0.6 }]}
    >
      <Icon name={done ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={done ? colors.route : colors.muted} />
      <Text style={[styles.item, { flex: 1 }]} numberOfLines={1}>{title}</Text>
      <Text style={styles.small}>{note}</Text>
    </Pressable>
  );
}

function SaveMap({ route }: { route: Route }) {
  const saved = useSavedMaps().find((m) => m.routeId === route.id);
  const chosen = toBasemap(useStore((s) => s.getSetting('basemap')));
  const maps = mapsToSave(route.points);
  // The one in view, unless it may not be saved here.
  const map = maps.find((m) => m === chosen) ?? maps[0];
  const save = () =>
    attempt('Could not save the map', async () => {
      await saveMap(route.id, route.name, dayPoints(route.points, route.days), map);
      store.setSetting('basemap', map);
    });
  const remove = () =>
    Alert.alert('Remove the saved map?', 'It can be saved again while you are online.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => attempt('Could not remove the map', () => removeMap(route.id)) },
    ]);
  const note = !saved
    ? map === chosen ? 'for no signal' : BASEMAPS[map].name
    : saved.percent >= 100
      ? `${BASEMAPS[saved.map].name}, ${(saved.bytes / 1e6).toFixed(0)} MB`
      : saved.failed ? `${saved.percent} %, goes on online` : `${saved.percent} %`;
  return <ToDo title="Save the map" note={note} done={!!saved && saved.percent >= 100} onPress={saved ? remove : save} />;
}

function CheckClosures({ route }: { route: Route }) {
  const [found, setFound] = useState<Closure[] | null>(null);
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    await attempt('Could not check for closures', async () => {
      setFound(parseClosures(await getJson(closuresUrl(route.points), 'The federal map service'), route.points));
    });
    setBusy(false);
  };
  return (
    <>
      <ToDo
        title="Check for closed trails"
        note={busy ? 'checking…' : found ? (found.length ? `${found.length} reported` : 'none reported') : 'needs internet'}
        done={!!found && !busy}
        disabled={busy}
        onPress={check}
      />
      {found && (
        <View style={{ gap: 6, paddingBottom: 8 }}>
          {found.map((c) => (
            <View key={c.title + c.duration + c.text} style={{ gap: 2 }}>
              <Text style={styles.strong}>{[c.type, c.title].filter(Boolean).join(': ')}</Text>
              <Text style={styles.rowDetail}>{[c.reason, c.duration].filter(Boolean).join(', ')}</Text>
              {!!c.text && <Text style={styles.text}>{c.text}</Text>}
            </View>
          ))}
          <Text style={styles.small}>Not every closure is reported, so follow the signs.{found.length > 0 && ' Source: Federal Roads Office (ASTRA)'}</Text>
        </View>
      )}
    </>
  );
}

const NONE: Pt[] = [];
const NO_NIGHTS: number[] = [];

export default function RouteScreen() {
  /** `edit`: straight from the list, and back to it. */
  const { id, edit } = useLocalSearchParams<{ id: string; edit?: string }>();
  const route = useStore((s) => s.getRoute(id), id);
  // The name of a new route arrives a moment later. What is typed wins.
  const [typed, setName] = useState<string | null>(null);
  const name = typed ?? route?.name ?? '';
  useShowOnMap('route', id, route?.points ?? NONE);
  useEffect(() => void nameRoute(id).catch((e) => console.warn('Name of the route:', e)), [id]);
  useEffect(() => void levelRoute(id).catch((e) => console.warn('Heights of the route:', e)), [id]);
  const [note, setNote] = useState(route?.note ?? '');
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(!!edit);
  /** Of a route of several days. */
  const [openDay, setOpenDay] = useState<number | null>(null);
  const marks = usePointNames({
    line: route?.points ?? NONE, waypoints: route?.waypoints ?? null, overnight: route?.overnight ?? NO_NIGHTS, routeId: id, ready: true,
  });

  const changed = !!route && (name.trim() !== route.name || note.trim() !== route.note);
  const release = useUnsaved(changed);

  const leave = () => {
    release();
    router.dismissTo('/hikes');
  };

  if (!route) return <Empty title="Route not found" text="It may have been deleted." />;

  const saveText = () => {
    if (changed) store.saveRoute({ ...route, name: name.trim() || route.name, note: note.trim() });
    if (edit) return leave();
    setEditing(false);
  };

  const loadHeights = async () => {
    setLoading(true);
    await attempt('Could not load heights', async () => {
      const m = await measureWithHeights(dayPoints(route.points, route.days));
      // Read again, since the name may have been changed in the meantime.
      const current = store.getRoute(id);
      if (current) store.saveRoute({ ...current, ...m });
    });
    setLoading(false);
  };
  const multiDay = route.days.length > 1;
  const { title, day } = nameTitle(route.name, route.points);
  const show = (points: Pt[]) => {
    setMap({ shown: { type: 'route', id }, selectedPlace: null, focus: points });
    router.dismissTo('/');
  };
  const cancel = () =>
    stopEditing(changed, edit ? leave : () => {
      setName(null);
      setNote(route.note);
      setEditing(false);
    });
  const sport = toSport(route.sport);
  const about = [...(sport === 'hike' ? [] : [SPORTS[sport].name]), ...(day === null ? [] : [formatDate(day)])].join(', ');
  const header = <Stack.Screen options={{ title: [title, about].filter(Boolean).join('\n'), headerLeft: editing ? () => <BackButton onPress={cancel} /> : undefined }} />;
  if (editing) {
    return (
      <Page
        automaticallyAdjustKeyboardInsets
        footer={
          <>
            <Button title="Save" kind="primary" onPress={saveText} />
            {route.waypoints && <Button title="Edit points" onPress={() => editRoute(route)} />}
            <Button
              title="Delete route"
              onPress={() =>
                confirmDelete(isFollowed(id) ? 'the route you are following' : 'this route', () => {
                  release();
                  router.back();
                  deleteRoute(id);
                })
              }
            />
          </>
        }
      >
        {header}
        <Field label="Name" value={name} onChangeText={setName} returnKeyType="done" />
        <Field label="Note" value={note} onChangeText={setNote} multiline />
      </Page>
    );
  }

  const days = dayPoints(route.points, route.days);
  const inSwiss = route.points.some(inSwitzerland);
  const start = (day: number | null, reverse = false) => walk({ type: 'route', id, day, reverse });
  return (
    <Page
      footer={canRecord && (
        <>
          <Button title={multiDay ? `Start day ${(openDay ?? 0) + 1}` : SPORTS[route.sport ? toSport(route.sport) : lastSport()].start} kind="primary" onPress={() => start(multiDay ? (openDay ?? 0) : null)} />
          {!multiDay && <Button title="Other way round" onPress={() => start(null, true)} />}
        </>
      )}
    >
      {header}
      <Stats
        items={[
          ['Distance', formatDistance(route.distance)],
          ['Ascent', formatHeight(route.ascent)],
          ['Descent', formatHeight(route.descent)],
          ...(multiDay ? [] : [['Time', formatDuration(timeFor(sport, route.distance, route.ascent, route.descent))] as [string, string]]),
        ]}
      />
      <Profile points={route.points} color={colors.route} marks={marks} />
      <GroundLegend days={days} />
      {(canSaveMaps || inSwiss) && (
        <View>
          {canSaveMaps && <SaveMap route={route} />}
          {inSwiss && <CheckClosures route={route} />}
        </View>
      )}
      {multiDay && <RouteDays route={route} open={openDay} onOpen={setOpenDay} onShow={show} />}
      {!!route.note && <Text style={styles.text}>{route.note}</Text>}
      <WayTypes days={days} />
      <View style={styles.buttons}>
        {route.ascent === null && <Button title={loading ? 'Loading heights…' : 'Load heights'} disabled={loading} onPress={loadHeights} />}
        <Button title="Edit" onPress={() => setEditing(true)} />
        <Button title="Export GPX" onPress={() => attempt('Export failed', () => shareRoute(route))} />
      </View>
    </Page>
  );
}
