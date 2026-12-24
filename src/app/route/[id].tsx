import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Alert } from '../../components/alert';
import { ElevationProfile } from '../../components/ElevationProfile';
import { RouteDays } from '../../components/RouteDays';
import { Page } from '../../components/Page';
import { Text } from '../../components/Text';
import { attempt, Button, confirmDelete, Empty, Field, Stats, styles } from '../../components/ui';
import { WaySummary } from '../../components/WaySummary';
import { store, useStore } from '../../data';
import { dayPoints } from '../../lib/days';
import { closuresUrl, parseClosures, type Closure } from '../../lib/closures';
import { formatDistance, formatDuration, formatHeight } from '../../lib/format';
import { walkingTimeMs } from '../../lib/geo';
import { inSwitzerland } from '../../lib/transit';
import type { Pt, Route } from '../../lib/types';
import { shareRoute } from '../../services/files';
import { measureWithHeights } from '../../services/heights';
import { getMap, setMap, showRecording } from '../../services/mapState';
import { BASEMAPS, mapsToSave } from '../../services/mapStyles';
import { nameRoute } from '../../services/nameRoute';
import { setNavigation, type Target } from '../../services/navigation';
import { allowNotifications } from '../../services/notify';
import { canSaveMaps, removeMap, saveMap, useSavedMaps } from '../../services/offlineMaps';
import { canRecord, startHike, updateGps } from '../../services/recording';
import { getJson } from '../../services/request';
import { reuseTrails } from '../../services/usePlannedRoute';
import { useUnsaved } from '../../services/useUnsaved';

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

function Closures({ route }: { route: Route }) {
  const [found, setFound] = useState<Closure[] | null>(null);
  const [busy, setBusy] = useState(false);
  if (!route.points.some(inSwitzerland)) return null;
  const check = async () => {
    setBusy(true);
    await attempt('Could not check for closures', async () => {
      setFound(parseClosures(await getJson(closuresUrl(route.points), 'The federal map service'), route.points));
    });
    setBusy(false);
  };
  return (
    <View style={{ gap: 8 }}>
      <Button title={busy ? 'Checking…' : 'Check for closed trails'} icon="warning-outline" disabled={busy} onPress={check} />
      {found?.length === 0 && <Text style={styles.text}>No closure is reported on this route. Not every closure is reported, so follow the signs.</Text>}
      {found?.map((c) => (
        <View key={c.title + c.duration + c.text} style={{ gap: 2 }}>
          <Text style={styles.rowTitle}>{[c.type, c.title].filter(Boolean).join(': ')}</Text>
          <Text style={styles.rowDetail}>{[c.reason, c.duration].filter(Boolean).join(', ')}</Text>
          {!!c.text && <Text style={styles.text}>{c.text}</Text>}
        </View>
      ))}
      {!!found?.length && <Text style={styles.small}>Source: Federal Roads Office (ASTRA)</Text>}
    </View>
  );
}

function OfflineMap({ route }: { route: Route }) {
  const saved = useSavedMaps().find((m) => m.routeId === route.id);
  const maps = mapsToSave(route.points);
  if (!canSaveMaps) return null;
  if (saved) {
    const size = `${(saved.bytes / 1e6).toFixed(0)} MB`;
    return (
      <View style={{ gap: 8 }}>
        <Text style={styles.text}>
          {saved.failed && saved.percent < 100
            ? 'The map is only partly saved. It continues when you are online.'
            : saved.percent < 100
              ? `Saving the map: ${saved.percent} %`
              : `${BASEMAPS[saved.map].name} is saved on this phone (${size}).`}
        </Text>
        <View style={styles.buttons}>
          <Button title="Remove map" onPress={() => attempt('Could not remove the map', () => removeMap(route.id))} />
        </View>
      </View>
    );
  }
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.text}>
        {maps.length > 0
          ? 'Save the map on this phone. Then it works without signal and uses less battery.'
          : 'No map that may be saved covers this area yet.'}
      </Text>
      <View style={styles.buttons}>
        {maps.map((map) => (
          <Button
            key={map}
            title={`Save ${BASEMAPS[map].name}`}
            icon="download-outline"
            onPress={() =>
              attempt('Could not save the map', async () => {
                await saveMap(route.id, route.name, dayPoints(route.points, route.days), map);
                store.setSetting('basemap', map);
              })
            }
          />
        ))}
      </View>
    </View>
  );
}

export default function RouteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const route = useStore((s) => s.getRoute(id), id);
  // The name of a new route arrives a moment later. What is typed wins.
  const [typed, setName] = useState<string | null>(null);
  const name = typed ?? route?.name ?? '';
  useEffect(() => void nameRoute(id).catch((e) => console.warn('Name of the route:', e)), [id]);
  const [note, setNote] = useState(route?.note ?? '');
  const [loading, setLoading] = useState(false);

  const changed = !!route && (name.trim() !== route.name || note.trim() !== route.note);
  const release = useUnsaved(changed);

  if (!route) return <Empty title="Route not found" text="It may have been deleted." />;

  const saveText = () => store.saveRoute({ ...route, name: name.trim() || route.name, note: note.trim() });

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

  return (
    <Page automaticallyAdjustKeyboardInsets>
      {multiDay ? (
        <>
          <RouteDays
            route={route}
            onShow={show}
            onWalk={canRecord ? (day) => walk({ type: 'route', id, day, reverse: false }) : undefined}
          />
          <Text style={styles.rowDetail}>
            {route.days.length} days in total: {formatDistance(route.distance)}, {formatHeight(route.ascent)} up,{' '}
            {formatHeight(route.descent)} down
          </Text>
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
          <ElevationProfile points={route.points} />
        </>
      )}
      <WaySummary days={dayPoints(route.points, route.days)} />
      {route.ascent === null && (
        <Button title={loading ? 'Loading heights…' : 'Load heights'} icon="trending-up-outline" disabled={loading} onPress={loadHeights} />
      )}
      <View style={styles.buttons}>
        <Button title={multiDay ? 'Show all days' : 'Show on map'} icon="map-outline" kind="primary" onPress={() => show(route.points)} />
        {route.waypoints && <Button title="Edit points" icon="create-outline" onPress={edit} />}
        <Button title="Export GPX" icon="share-outline" onPress={() => attempt('Export failed', () => shareRoute(route))} />
        <Button title="Trains and buses" icon="bus-outline" onPress={() => router.push({ pathname: '/transport', params: { route: id } })} />
      </View>
      {canRecord && !multiDay && (
        <View style={styles.buttons}>
          <Button title="Start walking" icon="walk-outline" kind="primary" onPress={() => walk({ type: 'route', id, day: null, reverse: false })} />
          <Button title="Other way round" icon="swap-horizontal" onPress={() => walk({ type: 'route', id, day: null, reverse: true })} />
        </View>
      )}
      <Closures route={route} />
      <OfflineMap route={route} />
      <Field label="Name" value={name} onChangeText={setName} returnKeyType="done" />
      <Field label="Note" value={note} onChangeText={setNote} multiline />
      <Button title="Save changes" disabled={!changed} onPress={saveText} />
      <Button
        title="Delete route"
        icon="trash-outline"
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
    </Page>
  );
}
