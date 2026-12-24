import * as Location from 'expo-location';
import { router, usePathname } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Alert } from './alert';
import { Text, TextInput } from './Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArticlePanel } from './ArticlePanel';
import { LayersPanel, MapChips, MapChoices } from './LayersPanel';
import { Camera, GeoJSONSource, Images, Layer, Map as MapView, Marker, RasterSource, type CameraRef, type LngLat } from './map';
import { PlanPanel } from './PlanPanel';
import { RecordPanel, RecordScreen } from './RecordPanel';
import { RailwayLines } from './RailwayLines';
import { ICON_SCALE, STOP_ICONS } from './stopIcons';
import { StopPanel } from './StopPanel';
import { closePages, LocateButton, MenuItem, PageItem, SideTitle } from './WebMenu';
import { attempt, Button, colors, CONTROL, groundColors, RoundButton, Row, styles } from './ui';
import { store, useStore, useTrack } from '../data';
import { dayPoints, tap, tappedPoint, undo } from '../lib/days';
import { formatDistance } from '../lib/format';
import { bounds, nearest, segments } from '../lib/geo';
import { photoArea } from '../lib/photos';
import { MANY_PINS, pinsNear, type Box } from '../lib/tiles';
import { stopColors, type MapStop } from '../lib/stops';
import type { Hike, Pt, TrackPoint } from '../lib/types';
import { groundParts, wayLengths } from '../lib/ways';
import { getMap, setMap, useMapState, type MapState } from '../services/mapState';
import { askForPosition, watchPosition, type Position } from '../services/position';
import { isDim, mapStyle, OVERLAYS, overlaySetting, toBasemap, type Overlay } from '../services/mapStyles';
import { findPlace } from '../services/search';
import { useArticles, useWikipediaSetting } from '../services/useArticles';
import { usePlannedRoute } from '../services/usePlannedRoute';
import { useRailways } from '../services/useRailways';
import { useDepartures, useStops, useStopsSetting } from '../services/useStops';
import { useVisible } from '../services/useVisible';

type Line = { color: string; points: { lat: number; lng: number }[] };
const lines = (parts: Line[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: parts.filter((p) => p.points.length > 1).map(({ color, points }) => ({
    type: 'Feature',
    properties: { color },
    geometry: { type: 'LineString', coordinates: points.map((q) => [q.lng, q.lat]) },
  })),
});
const walked = (parts: Line['points'][]) => lines(parts.map((points) => ({ color: colors.track, points })));

/** Colored by the ground. If it is not known, as for imported routes, the days alternate between two colors. */
const routeLines = (days: Pt[][], routing = false) =>
  lines(
    wayLengths(days)
      ? groundParts(days).map(({ ground, points }) => ({
          color: ground === 'unknown' && routing ? colors.route : groundColors[ground],
          points,
        }))
      : days.map((points, i) => ({ color: i % 2 ? colors.routeAlternate : colors.route, points })),
  );

function RouteLine({ id, data }: { id: string; data: GeoJSON.FeatureCollection }) {
  return (
    <GeoJSONSource id={id} data={data}>
      <Layer id={`${id}-casing`} type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': '#000', 'line-width': 8 }} />
      <Layer id={`${id}-line`} type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': ['get', 'color'], 'line-width': 4.5 }} />
    </GeoJSONSource>
  );
}

const NO_WAYPOINTS: LngLat[] = [];
const NO_STOPS: number[] = [];
const NO_TRACK: TrackPoint[] = [];

/** Pages where work would be lost, so a click on a place does not leave them. */
const BUSY = ['/sync', '/import', '/transport'];
/** The width of the menu and the sidebar in the web version. */
const SIDEBAR = 440;
const DRAFT = 'draftPlan';

/** Places are small on an overview and grow while zooming in. */
const iconSize = (zoom: number) => Math.min(22, Math.max(8, Math.round(zoom * 1.5 - 4)));

const START: { center: LngLat; zoom: number } = { center: [10.5, 47.6], zoom: 6 };
/** Where the map was last, since it is unloaded during recordings. */
let lastView: { center: LngLat; zoom: number } | null = null;
/** False until the map was moved on purpose. The map also reports its first, default view. */
let positioned = false;

/** The web version: a menu at the left edge, a sidebar for everything that opens, and the map. */
export function WebMap({ pages }: { pages: ReactNode }) {
  const { plan } = useMapState();
  // Brings back an unfinished plan after the page was reloaded or closed by accident.
  useEffect(() => {
    const draft = store.getSetting(DRAFT);
    if (!draft || getMap().plan) return;
    const restored: NonNullable<MapState['plan']> = JSON.parse(draft);
    const points = restored.waypoints.map(([lng, lat]) => ({ lat, lng }));
    setMap({ plan: restored, focus: points.length > 0 ? points : null });
  }, []);
  useEffect(() => {
    const draft = getMap().plan ? JSON.stringify(getMap().plan) : '';
    if (draft !== (store.getSetting(DRAFT) ?? '')) store.setSetting(DRAFT, draft);
  }, [plan]);
  return <MapScreen hike={null} track={NO_TRACK} pages={pages} />;
}

export function MapTab() {
  const { plan, candidate, selectedPlace, mapWhileRecording } = useMapState();
  const hike = useStore((s) => s.activeHike());
  const track = useTrack(hike?.id ?? '');

  if (hike && !mapWhileRecording && !plan && !candidate && !selectedPlace) {
    return <RecordScreen hike={hike} points={track} />;
  }
  return <MapScreen hike={hike} track={track} />;
}

function MapScreen({ hike, track, pages }: { hike: Hike | null; track: TrackPoint[]; pages?: ReactNode }) {
  const web = pages !== undefined;
  const path = usePathname();
  const pageOpen = web && path !== '/';
  const { width, height } = useWindowDimensions();
  const wide = width >= 560;
  const sidebar = Math.min(SIDEBAR, width * 0.5);
  const insets = useSafeAreaInsets();
  const camera = useRef<CameraRef>(null);
  /** The next position after a tap on "follow" also zooms in. */
  const zoomIn = useRef(false);
  const { plan, shown, selectedPlace, candidate, follow, focus } = useMapState();
  const [mapReady, setMapReady] = useState(false);
  const [permission, setPermission] = useState(false);
  const visible = useVisible();
  const [watched, setWatched] = useState<Position | null>(null);
  /** The height of the sidebar in the web version, 0 while nothing is open. */
  const covered = useRef(0);
  const [query, setQuery] = useState('');
  const [typing, setTyping] = useState(false);

  const basemap = toBasemap(useStore((s) => s.getSetting('basemap')));
  const overlays = useStore((s) => (Object.keys(OVERLAYS) as Overlay[]).filter((key) => s.getSetting(overlaySetting(key)) === 'on'));
  const wikipedia = useWikipediaSetting();
  const { articles, hint: articlesHint, look: lookForArticles } = useArticles(wikipedia.on ? wikipedia.language : null);
  const showsStops = useStopsSetting();
  const { stops, hint: stopsHint, look: lookForStops } = useStops(showsStops);
  const { railways, look: lookForRailways } = useRailways(showsStops);
  const hint = [articlesHint, stopsHint].filter(Boolean).join('\n');
  const [layersOpen, setLayersOpen] = useState(false);
  /** Only the map and a small bar, to plan with the whole map in view. */
  const [bare, setBare] = useState(false);
  const [icon, setIcon] = useState(iconSize(lastView?.zoom ?? 6));
  /** The country in the middle of the map, whose photos the satellite map shows. */
  const [photos, setPhotos] = useState(() => photoArea(lastView?.center ?? START.center));
  /** What the map shows. Only known if there are too many places to draw all of them. */
  const [view, setView] = useState<Box | null>(null);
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

  const trackLine = useMemo(() => walked(segments(track)), [track]);
  const shownLine = useMemo(
    () => (shown?.type === 'hike' ? walked : routeLines)(shownItem?.parts ?? []),
    [shownItem, shown?.type],
  );
  const routing = planned.status === 'routing';
  const planLine = useMemo(() => routeLines(planned.paths, routing), [planned.paths, routing]);
  const planDots = useMemo<GeoJSON.Feature>(
    () => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: plan?.waypoints ?? [] } }),
    [plan?.waypoints],
  );
  const articleDots = useMemo<GeoJSON.Feature>(
    () => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: articles.map((a) => [a.lng, a.lat]) } }),
    [articles],
  );

  const stopIcons = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: stops.map((s) => ({ type: 'Feature', properties: { kind: s.kind }, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } })),
    }),
    [stops],
  );
  const stop = candidate?.stop ?? null;
  const { lines: departures, problem: noDepartures, tracks } = useDepartures(stop, visible);
  /** One line of the stop that is shown alone. */
  const [chosen, setChosen] = useState<{ stop: MapStop; line: string } | null>(null);
  const chosenLine = chosen?.stop === stop ? (chosen?.line ?? null) : null;
  const stopLines = useMemo(() => {
    const ways = [...(tracks ?? [])].flatMap(([line, parts]) => (!chosenLine || line === chosenLine ? parts : []));
    return lines(ways.map(({ kind, points }) => ({ color: stopColors[kind], points })));
  }, [tracks, chosenLine]);

  const recording = hike?.status === 'recording';

  // One cheap look at the last known location, without turning GPS on.
  useEffect(() => {
    // A browser should only ask once the person taps the button.
    if (web || !visible || recording) return;
    (async () => {
      const { granted } = await Location.requestForegroundPermissionsAsync();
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
  }, [web, visible, recording]);

  useEffect(() => {
    if (!focus || !mapReady) return;
    positioned = true;
    const box = bounds(focus);
    if (box) {
      const isPoint = box[0] === box[2] && box[1] === box[3];
      if (isPoint && !web) camera.current?.jumpTo({ center: [box[0], box[1]], zoom: 14 });
      else {
        // Keep clear of what lies over the map: the menu and the sidebar, or the panel at the bottom.
        const padding = !web
          ? { top: 80, bottom: 260, left: 40, right: 40 }
          : wide
            ? { top: 40, bottom: 80, left: sidebar + 50, right: 60 }
            : { top: 50, bottom: height * 0.5, left: 40, right: 60 };
        camera.current?.fitBounds(box, { padding, duration: 0 });
      }
    }
    setMap({ focus: null });
  }, [focus, mapReady, web, wide, sidebar, height]);

  // GPS only runs while the map is on screen and follows the location. During a recording, the
  // recorded points are used instead of a second GPS request.
  const watch = permission && visible && follow && !recording;
  useEffect(() => {
    if (!watch) return;
    return watchPosition(setWatched, (e) => {
      setMap({ follow: false });
      Alert.alert('No location', e.message);
    });
  }, [watch]);
  const me = (recording ? track.at(-1) : undefined) ?? watched;

  const lat = me?.lat;
  const lng = me?.lng;
  const showMe = useCallback(() => {
    if (lat === undefined || lng === undefined) return;
    // Beside or above what lies over the map in the web version.
    const offset: [number, number] = !covered.current ? [0, 0] : wide ? [(sidebar + 12) / 2, 0] : [0, -(covered.current + CONTROL + 32) / 2];
    camera.current?.jumpTo({
      center: [lng, lat],
      ...(web && { offset }),
      ...(zoomIn.current && { zoom: Math.max(14, lastView?.zoom ?? 0) }),
    });
    positioned = true;
    zoomIn.current = false;
  }, [lat, lng, web, wide, sidebar]);
  useEffect(() => {
    if (follow && visible) showMe();
  }, [follow, visible, showMe]);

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
  /** Makes room for a place or spot that was clicked. Returns false if it has to wait. */
  const leavePage = () => {
    if (!web) return true;
    if (BUSY.includes(path)) return false;
    if (pageOpen) closePages();
    return true;
  };
  const pressMap = ([lng, lat]: LngLat) => {
    Keyboard.dismiss();
    const { plan: current, candidate: open } = getMap();
    const zoom = lastView?.zoom ?? 14;
    const spots = [
      ...stops.map((s) => ({ lat: s.lat, lng: s.lng, name: s.name, stop: s })),
      ...articles.map((a) => ({ lat: a.lat, lng: a.lng, name: a.title, article: a })),
    ];
    const spot = spots[nearest(spots, [lng, lat], zoom)];
    // Points of the plan come first, since they can be at the same spot.
    if (spot && !(current && tappedPoint(current, [lng, lat], zoom) > 0)) {
      // A page that is hidden while planning stays as it is.
      if (!(bare && current) && !leavePage()) return;
      setLayersOpen(false);
      setMap({ selectedPlace: null, candidate: spot });
      // On the phone its panel covers the plan, so a tap next to it only closes it.
    } else if (current && (web || !open)) tapPlan([lng, lat]);
    // In the web version nothing closes by clicking next to it.
    else if (!web) {
      setMap({ selectedPlace: null, candidate: null });
    }
  };
  const longPressMap = ([lng, lat]: LngLat) => {
    if (getMap().plan || !leavePage()) return;
    setLayersOpen(false);
    setMap({ selectedPlace: null, candidate: { lat, lng, name: '' } });
  };
  const locate = () =>
    attempt('No location', async () => {
      await askForPosition();
      setPermission(true);
      if (!follow) zoomIn.current = true;
      // In the web version every tap shows the location. Moving the map ends following.
      if (web) {
        if (follow) showMe();
        return setMap({ follow: true });
      }
      // First tap: follow. Second: also turn with the compass. Third: off.
      setTurn(follow && !turn);
      setMap({ follow: !follow || !turn });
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

  const hide = (
    <MenuItem
      label="Hide all windows"
      icon="chevron-down"
      onPress={() => {
        setLayersOpen(false);
        setMap({ candidate: null });
        setBare(true);
      }}
    />
  );
  const addToPlan = () => {
    if (!candidate) return;
    startPlan();
    const current = getMap().plan!;
    setMap({ plan: { ...current, waypoints: [...current.waypoints, [candidate.lng, candidate.lat]] }, candidate: null });
  };
  /** What is known about the spot from Wikipedia or a timetable. */
  let about: ReactNode = null;
  if (candidate && (candidate.article || stop)) {
    const buttons = (
      <>
        {plan ? <Button title="Add to route" onPress={addToPlan} /> : <Button title="Save place" onPress={saveCandidate} />}
        <Button title="Close" onPress={() => setMap({ candidate: null })} />
      </>
    );
    about = stop ? (
      <StopPanel
        stop={stop}
        lines={departures}
        problem={noDepartures}
        chosen={chosenLine}
        onChoose={(line) => setChosen(line === null ? null : { stop, line })}
      >
        {!plan && !hike && <Button title="Plan from here" kind="primary" onPress={addToPlan} />}
        {buttons}
      </StopPanel>
    ) : (
      <ArticlePanel article={candidate.article!}>{buttons}</ArticlePanel>
    );
  }
  let panel: ReactNode = null;
  if (layersOpen && !web) panel = <LayersPanel onClose={() => setLayersOpen(false)} />;
  // The web version has room for the plan and this.
  else if (about && !(web && plan)) panel = about;
  else if (plan) panel = <PlanPanel plan={plan} route={planned} followTrails={followTrails} corner={web && !wide && hide} />;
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
            {web && <Button title="Open" onPress={() => router.push(`/${shown!.type}/${shown!.id}`)} />}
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
      mapStyle={mapStyle(basemap, dim, photos)}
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
        const { center, zoom, bounds: box } = e.nativeEvent;
        lastView = { center, zoom };
        setIcon(iconSize(zoom));
        setPhotos(photoArea(center));
        if (places.length > MANY_PINS) setView(box);
        lookForArticles(box, zoom);
        lookForStops(box, zoom);
        lookForRailways(zoom);
      }}
      // On the phone the size changes only after zooming, because this would wake the app for every frame.
      {...(web && { onRegionIsChanging: (e: { nativeEvent: { zoom: number } }) => setIcon(iconSize(e.nativeEvent.zoom)) })}
      onDidFinishLoadingMap={() => setMapReady(true)}
    >
      <Camera
        ref={camera}
        initialViewState={lastView ?? START}
      />
      {overlays.map((key) => {
        const { tiles, maxzoom, attribution, bounds: area } = OVERLAYS[key];
        return (
          <RasterSource key={key} id={key} tiles={tiles} tileSize={256} maxzoom={maxzoom} attribution={attribution} {...(area && { bounds: area })}>
            <Layer
              id={key}
              type="raster"
              paint={{ 'raster-opacity': 0.75, 'raster-fade-duration': 0 }}
              // The app puts new layers on top, so one that is turned on later would cover the route.
              {...(!web && { beforeId: 'railways-edge' })}
            />
          </RasterSource>
        );
      })}
      {/* Below the route, and always there, because new layers go on top. */}
      <RailwayLines data={railways} visible={showsStops} faint={!!stop} />
      <GeoJSONSource id="stop-lines" data={stopLines}>
        <Layer id="stop-lines-edge" type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': '#fff', 'line-width': 6 }} />
        <Layer id="stop-lines" type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': ['get', 'color'], 'line-width': 3.5 }} />
      </GeoJSONSource>
      {shownItem && <RouteLine id="shown" data={shownLine} />}
      {hike && <RouteLine id="track" data={trackLine} />}
      {plan && <RouteLine id="plan" data={planLine} />}
      {wikipedia.on && (
        <GeoJSONSource id="articles" data={articleDots}>
          <Layer
            id="articles"
            type="circle"
            paint={{ 'circle-radius': 7, 'circle-color': colors.article, 'circle-stroke-color': '#000', 'circle-stroke-width': 3 }}
          />
        </GeoJSONSource>
      )}
      {showsStops && <Images images={STOP_ICONS} />}
      {showsStops && (
        <GeoJSONSource id="stops" data={stopIcons}>
          <Layer
            id="stops"
            type="symbol"
            layout={{ 'icon-image': ['get', 'kind'], 'icon-size': ICON_SCALE, 'icon-allow-overlap': true, 'icon-ignore-placement': true }}
          />
        </GeoJSONSource>
      )}
      {plan && (
        <GeoJSONSource id="plan-dots" data={planDots}>
          <Layer
            id="plan-dots"
            type="circle"
            paint={{ 'circle-radius': 6, 'circle-color': '#fff', 'circle-stroke-color': colors.route, 'circle-stroke-width': 3 }}
          />
        </GeoJSONSource>
      )}
      {pinsNear(places, view, (p) => p.id === selectedPlace).map((p) => {
        const list = lists.find((l) => l.id === p.listId);
        return (
          <Marker
            key={p.id}
            id={p.id}
            lngLat={[p.lng, p.lat]}
            onPress={() => {
              // While planning, a tap on a place adds it to the route.
              if (getMap().plan) tapPlan([p.lng, p.lat]);
              else if (leavePage()) {
                setLayersOpen(false);
                setMap({ selectedPlace: p.id, candidate: null });
              }
            }}
          >
            <View
              accessibilityLabel={p.name}
              style={[local.pin, p.id === selectedPlace && { transform: [{ scale: 1.5 }] }]}
            >
              <Text style={{ fontSize: icon, lineHeight: icon + 4 }}>{list?.emoji || '📍'}</Text>
            </View>
          </Marker>
        );
      })}
      {nights.map((at, i) => (
        <Marker key={`night-${i}`} id={`night-${i}`} lngLat={at} onPress={() => tapPlan(at)}>
          <View accessibilityLabel={`End of day ${i + 1}`} style={local.night}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: '#000' }}>{i + 1}</Text>
          </View>
        </Marker>
      ))}
      {candidate && (
        <Marker id="candidate" lngLat={[candidate.lng, candidate.lat]}>
          <View style={stop ? local.stop : local.candidate} />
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
    const hidden = bare && plan;
    const pagesShown = pageOpen && !hidden;
    const layers = layersOpen && !pagesShown;
    const openPlan = () => {
      if (pageOpen) closePages();
      setLayersOpen(false);
      setMap({ candidate: null });
      startPlan();
    };
    // The plan stays, whatever else is open. On a narrow screen there is only room for one line of it.
    const planning =
      plan && !hidden &&
      (!wide && (pageOpen || layers || about) ? (
        <Row title="Plan a route" detail={formatDistance(planned.measured.distance)} onPress={openPlan} />
      ) : (
        <ScrollView key="plan" style={local.plan} contentContainerStyle={local.part}>
          {wide && <SideTitle title="Plan a route" corner={hide} />}
          {panel}
        </ScrollView>
      ));
    const details = !pagesShown && !layers && (plan ? about : panel);
    const empty = !planning && !pagesShown && !layers && !details;
    const closeLayers = () => setLayersOpen(false);
    const layersItem = (
      <MenuItem
        label="Layers"
        icon="layers-outline"
        active={layers}
        onPress={() => {
          if (pagesShown) closePages();
          setLayersOpen(!layers);
        }}
      />
    );
    return (
      <View style={styles.screen}>
        {map}
        <View style={local.over} pointerEvents="box-none">
          <View style={local.upper} pointerEvents="box-none">
            {hint && !details && <Text style={[styles.small, styles.card, local.hint]}>{hint}</Text>}
            <View
              onLayout={(e) => {
                covered.current = e.nativeEvent.layout.height;
              }}
              style={[styles.card, wide ? { width: sidebar, maxHeight: '100%' } : local.sheet, !wide && plan && layers && local.low, empty && { display: 'none' }]}
            >
              {planning}
              {/* Stays mounted while closed, because it holds the navigation. */}
              <View key="pages" id="pages" style={[local.pages, !pagesShown && { display: 'none' }]}>{pages}</View>
              {layers && (
                <View key="layers" style={[local.part, { flexShrink: 1 }]}>
                  <SideTitle title="Layers" onClose={() => setLayersOpen(false)} />
                  <ScrollView style={{ flexShrink: 1 }}>
                    {plan ? <MapChips /> : <MapChoices />}
                  </ScrollView>
                </View>
              )}
              {details && <View key="details" style={local.part}>{details}</View>}
            </View>
          </View>
          {hidden && (
            <View role="toolbar" aria-label="Plan a route" style={[styles.card, local.bar]}>
              <MenuItem
                label="Show all windows"
                icon="chevron-up"
                text={routing ? '…' : formatDistance(planned.measured.distance)}
                onPress={() => {
                  closeLayers();
                  setBare(false);
                }}
              />
              <MenuItem label="Undo" icon="arrow-undo-outline" onPress={() => setMap({ plan: { ...plan, ...undo(plan) } })} />
              {layersItem}
            </View>
          )}
          <View role="navigation" style={[styles.card, local.bar, { width: wide ? SIDEBAR : '100%' }, hidden && { display: 'none' }]}>
            <PageItem href="/settings" label="Settings" icon="settings-outline" onOpen={closeLayers} />
            {layersItem}
            {/* A narrow screen has no room for words next to what is typed. */}
            {(wide || !typing) && (
              <>
                <PageItem href="/places" label="Places" small={!wide} onOpen={closeLayers} />
                <PageItem href="/hikes" label="Hikes" small={!wide} onOpen={closeLayers} />
                <MenuItem label="Plan" small={!wide} active={!!plan} onPress={openPlan} />
              </>
            )}
            <TextInput
              accessibilityLabel="Search the map"
              placeholder="Search"
              placeholderTextColor={colors.muted}
              value={query}
              onChangeText={setQuery}
              onFocus={() => setTyping(true)}
              onBlur={() => setTyping(false)}
              onSubmitEditing={search}
              returnKeyType="search"
              selectTextOnFocus
              style={[styles.text, local.search]}
            />
            <LocateButton active={follow} found={!!me} onPress={locate} />
          </View>
        </View>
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
        {hint && !layersOpen && !candidate && <Text style={[styles.small, local.hint]}>{hint}</Text>}
        <View style={local.panel}>{panel}</View>
      </View>
    </KeyboardAvoidingView>
  );
}

const local = StyleSheet.create({
  bottom: { position: 'absolute', left: 12, right: 12, bottom: 12, gap: 12, maxWidth: 460 },
  /** In the web version, the menu and the sidebar float over the map and are only as tall as their content. */
  over: { position: 'absolute', top: 12, left: 12, right: 12, bottom: 12, gap: 12, alignItems: 'flex-start' },
  upper: { flex: 1, width: '100%', justifyContent: 'flex-end', gap: 12 },
  /** Leaves a part of the map free on a narrow screen. */
  sheet: { width: '100%', maxHeight: '65%' },
  /** While planning, the map matters more than seeing all layers at once. */
  low: { maxHeight: '55%' },
  bar: { flexDirection: 'row', alignItems: 'center', padding: 4 },
  search: { flex: 1, minWidth: 0, height: CONTROL, marginHorizontal: 4, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.fill },
  part: { padding: 14, gap: 8 },
  /** Shrinks last, because the page below can scroll. */
  plan: { flexGrow: 0, flexShrink: 1, minHeight: 60 },
  /** useFit sets the height to that of the page. */
  pages: { height: 600, minHeight: 200, flexShrink: 1000, overflow: 'hidden' },
  tools: { alignSelf: 'flex-end', gap: 10 },
  hint: { alignSelf: 'flex-start', backgroundColor: colors.background, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 },
  panel: { backgroundColor: colors.background, borderRadius: 16, padding: 14 },
  /** Larger than the icon, so that it is easy to hit. */
  pin: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  me: { width: 20, height: 20, borderRadius: 10, borderWidth: 3, borderColor: '#fff', backgroundColor: '#1a73e8' },
  night: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: '#000', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  /** A frame around its symbol. */
  stop: { width: 34, height: 34, borderRadius: 11, borderWidth: 4, borderColor: '#000' },
  candidate: { width: 20, height: 20, borderRadius: 10, borderWidth: 4, borderColor: '#fff', backgroundColor: '#000' },
});
