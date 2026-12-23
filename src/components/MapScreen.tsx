import * as Location from 'expo-location';
import { router, usePathname } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text, TextInput } from './Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LayersPanel } from './LayersPanel';
import { Camera, GeoJSONSource, Layer, Map as MapView, Marker, RasterSource, type CameraRef, type LngLat } from './map';
import { PlanPanel } from './PlanPanel';
import { RecordPanel, RecordScreen } from './RecordPanel';
import { closePages, WebBar } from './WebBar';
import { attempt, Button, colors, RoundButton, styles } from './ui';
import { useStore } from '../data';
import { dayPoints, tap } from '../lib/days';
import { bounds, segments } from '../lib/geo';
import type { Hike, TrackPoint } from '../lib/types';
import { getMap, setMap, useMapState } from '../services/mapState';
import { isDim, mapStyle, OVERLAYS, overlaySetting, toBasemap, type Overlay } from '../services/mapStyles';
import { findPlace } from '../services/search';
import { usePlannedRoute } from '../services/usePlannedRoute';
import { useVisible } from '../services/useVisible';

const lines = (parts: { lat: number; lng: number }[][]): GeoJSON.Feature => ({
  type: 'Feature',
  properties: {},
  geometry: {
    type: 'MultiLineString',
    coordinates: parts.filter((p) => p.length > 1).map((p) => p.map((q) => [q.lng, q.lat])),
  },
});

function RouteLine({ id, data, color }: { id: string; data: GeoJSON.Feature; color: string }) {
  return (
    <GeoJSONSource id={id} data={data}>
      <Layer id={`${id}-casing`} type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': '#000', 'line-width': 8 }} />
      <Layer id={`${id}-line`} type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': color, 'line-width': 4.5 }} />
    </GeoJSONSource>
  );
}

const NO_WAYPOINTS: LngLat[] = [];
const NO_STOPS: number[] = [];
const NO_TRACK: TrackPoint[] = [];

/** Pages that hold no unsaved text, so a click on the map may close them. */
const LISTS = ['/hikes', '/places', '/settings'];
const CARD_WIDTH = 420;

/** Days alternate between two colors. */
const alternate = (days: { lat: number; lng: number }[][]) =>
  [0, 1].map((rest) => lines(days.filter((_, i) => i % 2 === rest)));

/** Where the map was last, since it is unloaded during recordings. */
let lastView: { center: LngLat; zoom: number } | null = null;
/** False until the map was moved on purpose. The map also reports its first, default view. */
let positioned = false;

/** The web version: one bar at the bottom, and the map with the open page on top of it. */
export function WebMap({ pages }: { pages: ReactNode }) {
  return <MapScreen hike={null} track={NO_TRACK} pages={pages} />;
}

export function MapTab() {
  const { plan, candidate, selectedPlace, mapWhileRecording } = useMapState();
  const hike = useStore((s) => s.activeHike());
  const hikeId = hike?.id ?? '';
  const track = useStore((s) => (hikeId ? s.hikePoints(hikeId) : []), hikeId);

  if (hike && !mapWhileRecording && !plan && !candidate && !selectedPlace) {
    return <RecordScreen hike={hike} points={track} />;
  }
  return <MapScreen hike={hike} track={track} />;
}

function MapScreen({ hike, track, pages }: { hike: Hike | null; track: TrackPoint[]; pages?: ReactNode }) {
  const web = pages !== undefined;
  const path = usePathname();
  const pageOpen = web && path !== '/';
  const wide = useWindowDimensions().width >= 760;
  const insets = useSafeAreaInsets();
  const camera = useRef<CameraRef>(null);
  const { plan, shown, selectedPlace, candidate, follow, focus } = useMapState();
  const [mapReady, setMapReady] = useState(false);
  const [permission, setPermission] = useState(false);
  const visible = useVisible();
  const [watched, setWatched] = useState<{ lat: number; lng: number } | null>(null);
  const [query, setQuery] = useState('');

  const basemap = toBasemap(useStore((s) => s.getSetting('basemap')));
  const overlays = useStore((s) => (Object.keys(OVERLAYS) as Overlay[]).filter((key) => s.getSetting(overlaySetting(key)) === 'on'));
  const [layersOpen, setLayersOpen] = useState(false);
  /** Turn the map in the direction the phone points. */
  const [turn, setTurn] = useState(false);
  const dim = isDim(useStore((s) => s.getSetting('dimMap')));
  const followTrails = useStore((s) => s.getSetting('followTrails')) !== 'off';
  const planned = usePlannedRoute(plan?.waypoints ?? NO_WAYPOINTS, plan?.overnight ?? NO_STOPS, followTrails);
  const lists = useStore((s) => s.lists());
  const places = useStore((s) => s.places());
  const shownKey = shown ? `${shown.type}/${shown.id}` : '';
  const shownItem = useStore((s) => {
    if (!shown) return null;
    if (shown.type === 'route') {
      const route = s.getRoute(shown.id);
      return route && { name: route.name, parts: dayPoints(route.points, route.days) };
    }
    const past = s.getHike(shown.id);
    return past && { name: past.name, parts: segments(s.hikePoints(shown.id)) };
  }, shownKey);

  const trackLine = useMemo(() => lines(segments(track)), [track]);
  const shownLines = useMemo(() => alternate(shown?.type === 'hike' ? [] : (shownItem?.parts ?? [])), [shownItem, shown?.type]);
  const pastLine = useMemo(() => lines(shown?.type === 'hike' ? (shownItem?.parts ?? []) : []), [shownItem, shown?.type]);
  const planLines = useMemo(
    () => alternate(planned.paths.map((day) => day.map(([lng, lat]) => ({ lng, lat })))),
    [planned.paths],
  );
  const planDots = useMemo<GeoJSON.Feature>(
    () => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: plan?.waypoints ?? [] } }),
    [plan?.waypoints],
  );

  const recording = hike?.status === 'recording';

  // One cheap look at the last known location, without turning GPS on.
  useEffect(() => {
    if (!visible || recording) return;
    (async () => {
      // A browser should only ask once the person taps the button.
      const { granted } = await (Platform.OS === 'web'
        ? Location.getForegroundPermissionsAsync()
        : Location.requestForegroundPermissionsAsync());
      setPermission(granted);
      const position = granted ? await Location.getLastKnownPositionAsync() : null;
      if (!position) return;
      const { latitude, longitude } = position.coords;
      setWatched({ lat: latitude, lng: longitude });
      if (!positioned && !getMap().focus && !getMap().shown) {
        positioned = true;
        camera.current?.jumpTo({ center: [longitude, latitude], zoom: 13 });
      }
    })().catch((e) => console.warn('No position:', e));
  }, [visible, recording]);

  useEffect(() => {
    if (!focus || !mapReady) return;
    positioned = true;
    const box = bounds(focus);
    if (box) {
      const isPoint = box[0] === box[2] && box[1] === box[3];
      if (isPoint && !web) camera.current?.jumpTo({ center: [box[0], box[1]], zoom: 14 });
      else {
        // Keep clear of the panel: at the bottom, or in a wide browser window at the left.
        const padding = web && wide
          ? { top: 40, bottom: 40, left: CARD_WIDTH + 52, right: 60 }
          : { top: 80, bottom: 260, left: 40, right: 40 };
        camera.current?.fitBounds(box, { padding, duration: 0 });
      }
    }
    setMap({ focus: null });
  }, [focus, mapReady, web, wide]);

  // GPS only runs while the map is on screen and follows the location. During a recording, the
  // recorded points are used instead of a second GPS request.
  const watch = permission && visible && follow && !recording;
  useEffect(() => {
    if (!watch) return;
    let stopped = false;
    let subscription: Location.LocationSubscription | undefined;
    Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 10 }, ({ coords }) =>
      setWatched({ lat: coords.latitude, lng: coords.longitude }),
    )
      .then((s) => {
        if (stopped) s.remove();
        else subscription = s;
      })
      .catch((e) => console.warn('No position:', e));
    return () => {
      stopped = true;
      subscription?.remove();
    };
  }, [watch]);
  const me = (recording ? track.at(-1) : undefined) ?? watched;

  const lat = me?.lat;
  const lng = me?.lng;
  useEffect(() => {
    if (follow && visible && lat !== undefined && lng !== undefined) {
      camera.current?.jumpTo({ center: [lng, lat] });
    }
  }, [follow, visible, lat, lng]);

  // The compass only runs in this mode, and small movements do not redraw the map.
  const turning = turn && follow && visible;
  useEffect(() => {
    if (!turning) return;
    const view = camera.current;
    let stopped = false;
    let shownHeading = -999;
    let subscription: Location.LocationSubscription | undefined;
    Location.watchHeadingAsync(({ trueHeading, magHeading }) => {
      const heading = trueHeading >= 0 ? trueHeading : magHeading;
      const change = Math.abs(((heading - shownHeading + 540) % 360) - 180);
      const center = lastView?.center;
      if (stopped || !center || change < 8) return;
      shownHeading = heading;
      view?.jumpTo({ center, bearing: heading });
    })
      .then((s) => {
        if (stopped) s.remove();
        else subscription = s;
      })
      .catch((e) => console.warn('No compass:', e));
    return () => {
      stopped = true;
      subscription?.remove();
      if (lastView) view?.jumpTo({ center: lastView.center, bearing: 0 });
    };
  }, [turning]);

  const place = places.find((p) => p.id === selectedPlace);

  const nights = plan
    ? [...plan.overnight].sort((a, b) => a - b).map((i) => plan.waypoints[i])
    : shown?.type === 'route'
      ? (shownItem?.parts ?? []).slice(0, -1).map((day): LngLat => [day[day.length - 1].lng, day[day.length - 1].lat])
      : [];

  const tapPlan = (at: LngLat) => {
    const current = getMap().plan;
    if (current) setMap({ plan: { ...current, ...tap(current, at, lastView?.zoom ?? 14) } });
  };
  /** Clicks on the map close an open list, but do nothing while a page with text fields is open. */
  const mapIsFree = () => {
    if (!pageOpen) return true;
    if (!LISTS.includes(path)) return false;
    closePages();
    return true;
  };
  const pressMap = ([lng, lat]: LngLat) => {
    Keyboard.dismiss();
    if (!mapIsFree()) return;
    const current = getMap().plan;
    if (current) tapPlan([lng, lat]);
    else {
      setMap({ selectedPlace: null, candidate: null });
    }
  };
  const longPressMap = ([lng, lat]: LngLat) => {
    if (getMap().plan || !mapIsFree()) return;
    setLayersOpen(false);
    setMap({ selectedPlace: null, candidate: { lat, lng, name: '' } });
  };
  const locate = () =>
    attempt('No location', async () => {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      setPermission(granted);
      if (!granted) throw new Error('Allow location access for this app in the settings of your phone.');
      // First tap: follow. Second: also turn with the compass. Third: off.
      if (!follow && me) camera.current?.jumpTo({ center: [me.lng, me.lat], zoom: 14 });
      const canTurn = Platform.OS !== 'web';
      setTurn(canTurn && follow && !turn);
      setMap({ follow: !follow || (canTurn && !turn) });
    });
  const search = () =>
    attempt('Search failed', async () => {
      const text = query.trim();
      if (!text) return;
      const spot = await findPlace(text);
      if (!spot) throw new Error(`Nothing found for "${text}".`);
      if (pageOpen) closePages();
      setLayersOpen(false);
      // While planning, a search only moves the map.
      setMap({ selectedPlace: null, candidate: getMap().plan ? null : { ...spot, name: text }, focus: [spot] });
    });
  const saveCandidate = () => {
    if (!candidate) return;
    setMap({ candidate: null });
    router.push({
      pathname: '/place/[id]',
      params: { id: 'new', lat: String(candidate.lat), lng: String(candidate.lng), name: candidate.name },
    });
  };

  const startPlan = () => {
    // Keep an unfinished plan instead of silently dropping it.
    if (!getMap().plan) setMap({ plan: { routeId: null, waypoints: [], overnight: [] }, shown: null, selectedPlace: null, candidate: null });
  };

  let panel: ReactNode = null;
  if (layersOpen) panel = <LayersPanel onClose={() => setLayersOpen(false)} />;
  else if (plan) panel = <PlanPanel plan={plan} route={planned} followTrails={followTrails} />;
  else if (candidate) {
    panel = (
      <View style={{ gap: 12 }}>
        <Text style={styles.heading}>{candidate.name || 'Selected spot'}</Text>
        <Text style={styles.small}>{candidate.lat.toFixed(5)}, {candidate.lng.toFixed(5)}</Text>
        <View style={styles.buttons}>
          <Button title="Save place" icon="bookmark-outline" kind="primary" onPress={saveCandidate} />
          <Button title="Close" onPress={() => setMap({ candidate: null })} />
        </View>
      </View>
    );
  } else if (place) {
    panel = (
      <View style={{ gap: 12 }}>
        <Text style={styles.heading}>{lists.find((l) => l.id === place.listId)?.emoji} {place.name}</Text>
        {!!place.note && <Text style={styles.text} numberOfLines={3}>{place.note}</Text>}
        <View style={styles.buttons}>
          <Button title="Open" kind="primary" onPress={() => router.push(`/place/${place.id}`)} />
          <Button title="Close" onPress={() => setMap({ selectedPlace: null })} />
        </View>
      </View>
    );
  } else if (!web || shownItem) {
    panel = (
      <View style={{ gap: 12 }}>
        {shownItem && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[styles.rowTitle, { flex: 1 }]} numberOfLines={1}>{shownItem.name}</Text>
            <Button title="Hide" onPress={() => setMap({ shown: null })} />
          </View>
        )}
        {hike ? (
          <RecordPanel hike={hike} points={track} />
        ) : !web && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              accessibilityLabel="Search the map"
              placeholder="Search the map"
              placeholderTextColor={colors.muted}
              keyboardAppearance="dark"
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={search}
              returnKeyType="search"
              clearButtonMode="while-editing"
              style={[styles.input, { flex: 1, minWidth: 0 }]}
            />
            <Button
              title="Plan"
              icon="git-branch-outline"
              onPress={startPlan}
            />
          </View>
        )}
      </View>
    );
  }

  const map = (
    <MapView
      style={StyleSheet.absoluteFill}
      mapStyle={mapStyle(basemap, dim)}
      logo={false}
      preferredFramesPerSecond={30}
      compassPosition={{ top: insets.top + 12, left: 12 }}
      attributionPosition={{ top: insets.top + 12, right: 12 }}
      onPress={(e) => pressMap(e.nativeEvent.lngLat)}
      onLongPress={(e) => longPressMap(e.nativeEvent.lngLat)}
      onRegionWillChange={(e) => {
        // Dragging the map ends following.
        if (!e.nativeEvent.userInteraction) return;
        positioned = true;
        if (getMap().follow) setMap({ follow: false });
      }}
      onRegionDidChange={(e) => {
        lastView = { center: e.nativeEvent.center, zoom: e.nativeEvent.zoom };
      }}
      onDidFinishLoadingMap={() => setMapReady(true)}
    >
      <Camera
        ref={camera}
        initialViewState={lastView ?? { center: [10.5, 47.6], zoom: 6 }}
      />
      {overlays.map((key) => {
        const { tiles, maxzoom, attribution, bounds: area } = OVERLAYS[key];
        return (
          <RasterSource key={key} id={key} tiles={tiles} tileSize={256} maxzoom={maxzoom} attribution={attribution} {...(area && { bounds: area })}>
            <Layer id={key} type="raster" paint={{ 'raster-opacity': 0.75, 'raster-fade-duration': 0 }} />
          </RasterSource>
        );
      })}
      {shownItem && <RouteLine id="past" data={pastLine} color={colors.track} />}
      {shownItem && <RouteLine id="shown-even" data={shownLines[1]} color={colors.routeAlternate} />}
      {shownItem && <RouteLine id="shown-odd" data={shownLines[0]} color={colors.route} />}
      {hike && <RouteLine id="track" data={trackLine} color={colors.track} />}
      {plan && <RouteLine id="plan-even" data={planLines[1]} color={colors.routeAlternate} />}
      {plan && <RouteLine id="plan-odd" data={planLines[0]} color={colors.route} />}
      {plan && (
        <GeoJSONSource id="plan-dots" data={planDots}>
          <Layer
            id="plan-dots"
            type="circle"
            paint={{ 'circle-radius': 6, 'circle-color': '#fff', 'circle-stroke-color': colors.route, 'circle-stroke-width': 3 }}
          />
        </GeoJSONSource>
      )}
      {places.map((p) => {
        const list = lists.find((l) => l.id === p.listId);
        return (
          <Marker
            key={p.id}
            id={p.id}
            lngLat={[p.lng, p.lat]}
            onPress={() => {
              if (!mapIsFree()) return;
              // While planning, a tap on a place adds it to the route.
              if (getMap().plan) tapPlan([p.lng, p.lat]);
              else {
                setLayersOpen(false);
                setMap({ selectedPlace: p.id, candidate: null });
              }
            }}
          >
            <View
              accessibilityLabel={p.name}
              style={[local.pin, { borderColor: list?.color }, p.id === selectedPlace && { transform: [{ scale: 1.25 }] }]}
            >
              <Text style={{ fontSize: 15 }}>{list?.emoji}</Text>
            </View>
          </Marker>
        );
      })}
      {nights.map((at, i) => (
        <Marker key={`night-${i}`} id={`night-${i}`} lngLat={at} onPress={() => mapIsFree() && tapPlan(at)}>
          <View accessibilityLabel={`End of day ${i + 1}`} style={local.night}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: '#000' }}>{i + 1}</Text>
          </View>
        </Marker>
      ))}
      {candidate && (
        <Marker id="candidate" lngLat={[candidate.lng, candidate.lat]}>
          <View style={local.candidate} />
        </Marker>
      )}
      {me && (
        <Marker id="me" lngLat={[me.lng, me.lat]}>
          <View accessibilityLabel="Your location" style={local.me} />
        </Marker>
      )}
    </MapView>
  );

  if (web) {
    return (
      <View style={styles.screen}>
        <View style={{ flex: 1 }}>
          {map}
          {panel && !pageOpen && <View style={[local.card, wide && { right: 'auto', width: CARD_WIDTH }, local.panel]}>{panel}</View>}
          {/* Stays mounted while closed, because it holds the navigation. */}
          <View style={[local.page, wide && local.pageWide, !pageOpen && { display: 'none' }]}>{pages}</View>
        </View>
        <WebBar
          query={query}
          onQuery={setQuery}
          onSearch={search}
          onOpenPage={() => setLayersOpen(false)}
          actions={[
            {
              icon: 'git-branch-outline',
              label: 'Plan',
              active: !!plan,
              onPress: () => {
                if (pageOpen) closePages();
                setLayersOpen(false);
                // A second click closes a plan that is still empty.
                if (plan && !plan.waypoints.length && !pageOpen && !layersOpen) setMap({ plan: null });
                else startPlan();
              },
            },
            {
              icon: 'layers-outline',
              label: 'Layers',
              active: layersOpen && !pageOpen,
              onPress: () => {
                if (pageOpen) closePages();
                setLayersOpen(pageOpen || !layersOpen);
              },
            },
            { icon: 'locate', label: 'Locate', active: follow, onPress: locate },
          ]}
        />
      </View>
    );
  }
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'height' : undefined}>
      {map}
      <View style={local.bottom} pointerEvents="box-none">
        <View style={local.tools} pointerEvents="box-none">
          <RoundButton
            icon="layers-outline"
            label="Choose the map"
            active={layersOpen}
            onPress={() => setLayersOpen(!layersOpen)}
          />
          <RoundButton icon={turning ? 'compass' : 'locate'} label="Follow my location" active={follow} onPress={locate} />
        </View>
        <View style={local.panel}>{panel}</View>
      </View>
    </KeyboardAvoidingView>
  );
}

const local = StyleSheet.create({
  bottom: { position: 'absolute', left: 12, right: 12, bottom: 12, gap: 12, maxWidth: 460 },
  card: { position: 'absolute', bottom: 12, left: 12, right: 12 },
  page: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  pageWide: { top: 12, left: 12, right: 'auto', bottom: 12, width: CARD_WIDTH, borderRadius: 16 },
  tools: { alignSelf: 'flex-end', gap: 10 },
  panel: { backgroundColor: colors.background, borderRadius: 16, padding: 14 },
  pin: {
    width: 32, height: 32, borderRadius: 16, borderWidth: 2, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center',
  },
  me: { width: 20, height: 20, borderRadius: 10, borderWidth: 3, borderColor: '#fff', backgroundColor: '#1a73e8' },
  night: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: '#000', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  candidate: { width: 20, height: 20, borderRadius: 10, borderWidth: 4, borderColor: '#fff', backgroundColor: '#000' },
});
