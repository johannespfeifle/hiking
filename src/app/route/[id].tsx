import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Alert } from '../../components/alert';
import { ElevationProfile } from '../../components/ElevationProfile';
import { RouteDays } from '../../components/RouteDays';
import { BackButton } from '../../components/Menu';
import { Page } from '../../components/Page';
import { Text } from '../../components/Text';
import { attempt, Button, confirmDelete, Empty, Field, Section, Stats, styles } from '../../components/ui';
import { WaySummary } from '../../components/WaySummary';
import { store, useStore } from '../../data';
import { dayPoints } from '../../lib/days';
import { closuresUrl, parseClosures, type Closure } from '../../lib/closures';
import { formatDate, formatDistance, formatDuration, formatHeight } from '../../lib/format';
import { inSwitzerland, walkingTimeMs } from '../../lib/geo';
import { nameTitle } from '../../lib/routeNames';
import type { Pt, Route } from '../../lib/types';
import { shareRoute } from '../../services/files';
import { measureWithHeights } from '../../services/heights';
import { getMap, setMap, showRecording } from '../../services/mapState';
import { BASEMAPS, mapsToSave, toBasemap } from '../../services/mapStyles';
import { nameRoute } from '../../services/names';
import { setNavigation, type Target } from '../../services/navigation';
import { allowNotifications } from '../../services/notify';
import { canSaveMaps, removeMap, saveMap, useSavedMaps } from '../../services/offlineMaps';
import { canRecord, startHike, updateGps } from '../../services/recording';
import { getJson } from '../../services/request';
import { reuseTrails } from '../../services/usePlannedRoute';
import { useShowOnMap } from '../../services/useShowOnMap';
import { stopEditing, useUnsaved } from '../../services/useUnsaved';

/** Records a hike and guides along the route. */
const walk = (target: Target) =>
  attempt('Could not start', async () => {
    setNavigation(target);
    try {
      await allowNotifications();
      if (store.activeHike()) await updateGps();
      else await startHike();
    } catch (e) {
      setNavigation(null);
      throw e;
    }
    setMap({ shown: { type: 'route', id: target.id }, selectedPlace: null, candidate: null, plan: null });
    showRecording();
    router.dismissTo('/');
  });

/** A button that asks for closed trails, and what it found. */
function useClosures(route: Route | null) {
  const [found, setFound] = useState<Closure[] | null>(null);
  const [busy, setBusy] = useState(false);
  if (!route?.points.some(inSwitzerland)) return {};
  const check = async () => {
    setBusy(true);
    await attempt('Could not check for closures', async () => {
      setFound(parseClosures(await getJson(closuresUrl(route.points), 'The federal map service'), route.points));
    });
    setBusy(false);
  };
  return {
    button: <Button title={busy ? 'Checking…' : 'Check for closed trails'} disabled={busy} onPress={check} />,
    result: found && (
      <Section title="Closed trails">
        {found.length === 0 && <Text style={styles.text}>No closure is reported on this route. Not every closure is reported, so follow the signs.</Text>}
        {found.map((c) => (
          <View key={c.title + c.duration + c.text} style={{ gap: 2 }}>
            <Text style={styles.rowTitle}>{[c.type, c.title].filter(Boolean).join(': ')}</Text>
            <Text style={styles.rowDetail}>{[c.reason, c.duration].filter(Boolean).join(', ')}</Text>
            {!!c.text && <Text style={styles.text}>{c.text}</Text>}
          </View>
        ))}
        {found.length > 0 && <Text style={styles.small}>Source: Federal Roads Office (ASTRA)</Text>}
      </Section>
    ),
  };
}

/** What needs the internet, so it has to be done before the walk: saving the map and looking for closed trails. */
function BeforeYouGo({ route }: { route: Route }) {
  const saved = useSavedMaps().find((m) => m.routeId === route.id);
  const chosen = toBasemap(useStore((s) => s.getSetting('basemap')));
  const closures = useClosures(route);
  const maps = mapsToSave(route.points);
  // The one in view, unless it may not be saved here.
  const map = maps.find((m) => m === chosen) ?? maps[0];
  if (!canSaveMaps && !closures.button) return null;
  return (
    <>
      <Section title="Before you go">
        <View style={styles.buttons}>
          {canSaveMaps && !saved && (
            <Button
              title="Save the map"
              onPress={() =>
                attempt('Could not save the map', async () => {
                  await saveMap(route.id, route.name, dayPoints(route.points, route.days), map);
                  store.setSetting('basemap', map);
                })
              }
            />
          )}
          {saved && <Button title="Remove map" onPress={() => attempt('Could not remove the map', () => removeMap(route.id))} />}
          {closures.button}
        </View>
        {canSaveMaps && (
          <Text style={styles.small}>
            {!saved
              ? `Saves "${BASEMAPS[map].name}" for walking without signal, which also uses less battery.`
              : saved.failed && saved.percent < 100
                ? 'The map is only partly saved. It continues when you are online.'
                : saved.percent < 100
                  ? `Saving the map: ${saved.percent} %`
                  : `${BASEMAPS[saved.map].name} is saved on this phone (${(saved.bytes / 1e6).toFixed(0)} MB).`}
          </Text>
        )}
      </Section>
      {closures.result}
    </>
  );
}

const NONE: Pt[] = [];

export default function RouteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const route = useStore((s) => s.getRoute(id), id);
  // The name of a new route arrives a moment later. What is typed wins.
  const [typed, setName] = useState<string | null>(null);
  const name = typed ?? route?.name ?? '';
  useShowOnMap('route', id, route?.points ?? NONE);
  useEffect(() => void nameRoute(id).catch((e) => console.warn('Name of the route:', e)), [id]);
  const [note, setNote] = useState(route?.note ?? '');
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);

  const changed = !!route && (name.trim() !== route.name || note.trim() !== route.note);
  const release = useUnsaved(changed);

  if (!route) return <Empty title="Route not found" text="It may have been deleted." />;

  const saveText = () => {
    if (changed) store.saveRoute({ ...route, name: name.trim() || route.name, note: note.trim() });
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
  const startEdit = () => {
    reuseTrails(route);
    setMap({ plan: { routeId: id, waypoints: route.waypoints!, overnight: route.overnight }, shown: null, selectedPlace: null, focus: route.points });
    router.dismissTo('/');
  };
  const edit = () => {
    if (!getMap().plan?.waypoints.length) return startEdit();
    Alert.alert('Replace the open plan?', 'There is an unsaved route on the map. It would be lost.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Replace', style: 'destructive', onPress: startEdit },
    ]);
  };

  const cancel = () =>
    stopEditing(changed, () => {
      setName(null);
      setNote(route.note);
      setEditing(false);
    });
  const header = <Stack.Screen options={{ title: day === null ? title : `${title}\n${formatDate(day)}`, headerLeft: editing ? () => <BackButton onPress={cancel} /> : undefined }} />;
  if (editing) {
    return (
      <Page automaticallyAdjustKeyboardInsets>
        {header}
        <Field label="Name" value={name} onChangeText={setName} returnKeyType="done" />
        <Field label="Note" value={note} onChangeText={setNote} multiline />
        <View style={styles.buttons}>
          <Button title="Save" kind="primary" onPress={saveText} />
          {route.waypoints && <Button title="Edit points" onPress={edit} />}
          <Button
            title="Delete route"
            onPress={() =>
              confirmDelete('this route', () => {
                if (getMap().shown?.id === id) setMap({ shown: null });
                release();
                router.back();
                store.deleteRoute(id);
                removeMap(id).catch((e) => console.warn('Saved map:', e));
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
      {multiDay ? (
        <>
          <Stats
            items={[
              ['Distance', formatDistance(route.distance)],
              ['Ascent', formatHeight(route.ascent)],
              ['Descent', formatHeight(route.descent)],
            ]}
          />
          <RouteDays
            route={route}
            onShow={show}
            onWalk={canRecord ? (day) => walk({ type: 'route', id, day, reverse: false }) : undefined}
          />
        </>
      ) : (
        <>
          <Stats
            items={[
              ['Distance', formatDistance(route.distance)],
              ['Ascent', formatHeight(route.ascent)],
              ['Descent', formatHeight(route.descent)],
              ['Time', formatDuration(walkingTimeMs(route.distance, route.ascent, route.descent))],
            ]}
          />
          {canRecord && (
            <View style={styles.buttons}>
              <Button title="Start walking" kind="primary" onPress={() => walk({ type: 'route', id, day: null, reverse: false })} />
              <Button title="Other way round" onPress={() => walk({ type: 'route', id, day: null, reverse: true })} />
            </View>
          )}
          <ElevationProfile points={route.points} />
        </>
      )}
      {!!route.note && <Text style={styles.text}>{route.note}</Text>}
      <BeforeYouGo route={route} />
      <WaySummary days={dayPoints(route.points, route.days)} />
      <View style={styles.buttons}>
        {route.ascent === null && <Button title={loading ? 'Loading heights…' : 'Load heights'} disabled={loading} onPress={loadHeights} />}
        <Button title="Edit" onPress={() => setEditing(true)} />
        <Button title="Export GPX" onPress={() => attempt('Export failed', () => shareRoute(route))} />
      </View>
    </Page>
  );
}
