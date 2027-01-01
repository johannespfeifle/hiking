import * as Location from 'expo-location';
import { router, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, StyleSheet, useWindowDimensions, View, type TextInput as NativeInput } from 'react-native';
import { Alert } from './alert';
import { Text, TextInput } from './Text';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArticlePanel } from './ArticlePanel';
import { MapChoice } from './LayersPanel';
import { Camera, Corner, GeoJSONSource, Images, Layer, Map as MapView, Marker, RasterSource, type CameraRef, type LngLat } from './map';
import { CloseButton, closePages, MenuItem, PageItem, PositionButton, RecordButton, SmallWindow, TALL_BUTTON, TallButton, WindowTitle } from './Menu';
import { Sheet, SheetScroll } from './Sheet';
import { closePlan, PlanPanel, planText, UndoItem } from './PlanPanel';
import { SearchPanel } from './SearchPanel';
import { RecordBanner, RecordScreen } from './RecordPanel';
import { Scale, setScale, setScaleRoom } from './Scale';
import { SportButtons } from './SportButtons';
import { RailwayLines } from './RailwayLines';
import { ICON_SCALE, STOP_ICONS } from './stopIcons';
import { StopPanel } from './StopPanel';
import { attempt, Button, colors, CONTROL, groundColors, MOUSE, STRONG, styles, WIDE } from './ui';
import { store, useStore, useTrack } from '../data';
import { dayPoints, heldPoint, isSame, movePoint, tap, tappedPoint } from '../lib/days';
import { hikeText, routeText } from '../lib/format';
import { bounds, metresPerPoint, nearest, nearestLine, segments, splitTrack } from '../lib/geo';
import { NAMES } from '../lib/hikingMap';
import { nextServices } from '../lib/mapAreas';
import { officialAt } from '../lib/officialMaps';
import { nextPhotos } from '../lib/photos';
import { MANY_PINS, middleFor, nameSide, pinsNear, type Box } from '../lib/tiles';
import { stopColors, type MapStop } from '../lib/stops';
import { toSport } from '../lib/sports';
import type { Place, Pt, Sport } from '../lib/types';
import { groundParts, wayLengths } from '../lib/ways';
import { getMap, setMap, showRecording, useMapState, type MapState } from '../services/mapState';
import { askForPosition, watchPosition, type Position } from '../services/position';
import { getNavigation } from '../services/navigation';
import { isDim, isDrawn, mapStyle, OVERLAYS, overlaySetting, toBasemap, type Overlay } from '../services/mapStyles';
import { canRecord, changeSport, setDetail, startHike } from '../services/recording';
import { isSure, type Hit } from '../lib/search';
import { ENOUGH, useSearch } from '../services/useSearch';
import { useMapRest } from '../services/useMapRest';
import { useSeenHeight } from '../services/useSeenHeight';
import { useArticles, useWikipediaSetting } from '../services/useArticles';
import { useBarStyle } from '../services/useBarStyle';
import { usePlannedRoute } from '../services/usePlannedRoute';
import { useRailways } from '../services/useRailways';
import { useDepartures, useStops, useStopsSetting } from '../services/useStops';
import { useSavedLines } from '../services/useSavedLines';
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

/** How solid a planned route is. What was walked is solid, and lies on top. */
const PLANNED = 0.7;
const NO_LINES = lines([]);

/** `goesOn`: it starts where another line ends, so its black edge must not reach over that one. */
function RouteLine({ id, data, goesOn, planned }: { id: string; data: GeoJSON.FeatureCollection; goesOn?: boolean; planned?: boolean }) {
  return (
    <GeoJSONSource id={id} data={data}>
      <Layer
        id={`${id}-casing`}
        type="line"
        layout={{ 'line-join': 'round', 'line-cap': goesOn ? 'butt' : 'round' }}
        // Of a planned one only beside it, because it would shine through.
        paint={{ 'line-color': '#000', 'line-width': planned ? 1.75 : 8, 'line-gap-width': planned ? 4.5 : 0, 'line-opacity': planned ? PLANNED : 1 }}
      />
      <Layer
        id={`${id}-line`}
        type="line"
        layout={{ 'line-join': 'round', 'line-cap': 'round' }}
        paint={{ 'line-color': ['get', 'color'], 'line-width': 4.5, 'line-opacity': planned ? PLANNED : 1 }}
      />
    </GeoJSONSource>
  );
}

const NO_WAYPOINTS: LngLat[] = [];
const NO_STOPS: number[] = [];
const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };
const WEB = Platform.OS === 'web';

/** Pages where work would be lost, so a click on a place does not leave them. */
const BUSY = ['/sync', '/import'];
/** The width of the menu and the sidebar on a wide screen. */
const SIDEBAR = 440;
/** The north arrow that the map library draws on the phone. */
const COMPASS = 40;
/** Where the scale begins, below the buttons at the right. */
const SCALE = WEB ? (MOUSE ? 230 : 208) : 12 + COMPASS + 10 + 44 + 32;
/** Enough for a plan without scrolling, in screen points. */
const LOW = 392;
/** The height of the menu. */
const MENU = CONTROL + 8;
const DRAFT = 'draftPlan';
/** In degrees. What is smaller fits above an open window at zoom 16. */
const TINY = 0.001;
/** The zoom for a place that was chosen: paths and houses around it can be read. */
const CLOSE = 15;

/** Places are small on an overview and grow while zooming in. */
const iconSize = (zoom: number) => Math.min(22, Math.max(8, Math.round(zoom * 1.5 - 4)));

const START: { center: LngLat; zoom: number } = { center: [10.5, 47.6], zoom: 6 };
/** Where the map was last, since it is unloaded during recordings. */
let lastView: { center: LngLat; zoom: number } | null = null;
/** False until the map was moved on purpose. The map also reports its first, default view. */
let positioned = false;

/** Which services the map asked last, so that it starts with the right ones. */
const SERVICES = 'mapServices';

/** Brings back an unfinished plan after the app was closed or the page was reloaded by accident. */
function useDraft(plan: MapState['plan']) {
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
}

/** True while the keyboard of the phone covers the lower half of the screen. */
function useKeyboard(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const when = Platform.OS === 'ios' ? 'Will' : 'Did';
    const subscriptions = [
      Keyboard.addListener(`keyboard${when}Show`, () => setOpen(true)),
      Keyboard.addListener(`keyboard${when}Hide`, () => setOpen(false)),
    ];
    return () => subscriptions.forEach((s) => s.remove());
  }, []);
  return open;
}

/**
 * Looks up the camera at the last moment: the map may be gone by now, because a recording can hide it.
 * Moving the camera of a map that is gone closes the app.
 */
function turnMap(camera: RefObject<CameraRef | null>, bearing: number) {
  if (lastView) camera.current?.jumpTo({ center: lastView.center, bearing });
}

/** The map fills the window. The menu at the bottom and everything that opens float over it, `pages` too. */
export function MapScreen({ pages }: { pages: ReactNode }) {
  const active = useStore((s) => s.activeHike());
  const hike = canRecord ? active : null;
  const track = useTrack(hike?.id ?? '');
  const path = usePathname();
  const pageOpen = path !== '/';
  const { width, height } = useWindowDimensions();
  const wide = width >= WIDE;
  const sidebar = Math.min(SIDEBAR, width * 0.5);
  const insets = useSafeAreaInsets();
  /** The bar at the bottom of a phone without a home button may touch the margin, but not the menu. */
  const bottom = Math.max(12, insets.bottom - 8);
  /** On the iPhone, the map library already keeps its own buttons below the camera. */
  const ornaments = Platform.OS === 'ios' ? 12 : insets.top + 12;
  const camera = useRef<CameraRef>(null);
  /** The hikes that are always on the map. */
  const saved = useSavedLines();
  const savedLines = useMemo(
    () => lines(saved.flatMap((l) => l.parts.map((points) => ({ color: l.type === 'route' ? colors.route : colors.track, points })))),
    [saved],
  );
  /** The next position after a tap on "follow" also zooms in. */
  const zoomIn = useRef(false);
  const { plan, shown, selectedPlace, nameSide: side, moving, movingPoint, candidate, follow, here, focus, mapWhileRecording, pageHeight } = useMapState();
  useDraft(plan);
  const keyboard = useKeyboard();
  const [mapReady, setMapReady] = useState(false);
  /** Only the numbers of the recording, on black. The map is unloaded then. */
  const numbers = !!hike && !mapWhileRecording;
  if (numbers && mapReady) setMapReady(false);
  const [permission, setPermission] = useState(false);
  const visible = useVisible();
  const [watched, setWatched] = useState<Position | null>(null);
  /** The height of the open window, 0 while there is none, and of the lines below it. */
  const covered = useRef(0);
  const lower = useRef(MENU);
  /** The same height, for the black screen, which leaves room for it. */
  const [room, setRoom] = useState(MENU);
  const [query, setQuery] = useState('');
  /** The field is only there while something is looked for. */
  const [searching, setSearching] = useState(false);
  const field = useRef<ComponentRef<typeof NativeInput>>(null);
  const [lng0, lat0] = lastView?.center ?? START.center;
  const found = useSearch(query, { lat: lat0, lng: lng0 });
  const searchWindow = searching && query.trim().length >= ENOUGH;
  const seenHeight = useSeenHeight(searching);

  const basemap = toBasemap(useStore((s) => s.getSetting('basemap')));
  const overlays = useStore((s) => (Object.keys(OVERLAYS) as Overlay[]).filter((key) => s.getSetting(overlaySetting(key)) === 'on'));
  const wikipedia = useWikipediaSetting();
  const { articles, hint: articlesHint, look: lookForArticles } = useArticles(wikipedia.on ? wikipedia.language : null);
  const showsStops = useStopsSetting();
  const { stops, hint: stopsHint, look: lookForStops } = useStops(showsStops);
  const { railways, look: lookForRailways } = useRailways(showsStops);
  const hint = [articlesHint, stopsHint].filter(Boolean).join('\n');
  /** The layers can be switched in the settings, and here while planning. */
  const [layersOpen, setLayersOpen] = useState(false);
  /** What is found takes the place of a page, which stays as it is behind it. */
  const pagesShown = pageOpen && !searchWindow;
  const layers = layersOpen && !!plan && !pagesShown && !searchWindow && !numbers;
  const closeSearch = () => {
    setSearching(false);
    setQuery('');
  };
  /** The buttons for the sports, above the menu. They are no window, so a tap on the map closes them. */
  const [sportsOpen, setSportsOpen] = useState(false);
  const sports = sportsOpen && !pagesShown && !searchWindow && !numbers;
  const closeWindows = () => {
    setLayersOpen(false);
    setSportsOpen(false);
    closeSearch();
  };
  /** One line instead of the window, to plan with the whole map in view. */
  const [planSmall, setPlanSmall] = useState(false);
  if (planSmall && !plan) setPlanSmall(false);
  const [icon, setIcon] = useState(iconSize(lastView?.zoom ?? 6));
  /** Whose photos the satellite map shows. */
  const [photos, setPhotos] = useState(() => nextPhotos('', lastView?.center ?? START.center, null, 0));
  /** Whose official map is shown. */
  const [official, setOfficial] = useState<string>(() => officialAt(lastView?.center ?? START.center));
  /** The services of single countries that our own map asks. */
  const [services, setServices] = useState(() => store.getSetting(SERVICES));
  /** What the map shows. Only known if there are too many places to draw all of them. */
  const [view, setView] = useState<Box | null>(null);
  /** Turn the map in the direction the phone points. */
  const [turn, setTurn] = useState(false);
  const dim = isDim(useStore((s) => s.getSetting('dimMap')));
  const bar = useBarStyle();
  const followTrails = useStore((s) => s.getSetting('followTrails')) !== 'off';
  const planned = usePlannedRoute(plan?.waypoints ?? NO_WAYPOINTS, plan?.overnight ?? NO_STOPS, followTrails, toSport(plan?.sport));
  const lists = useStore((s) => s.lists());
  const places = useStore((s) => s.places());
  const shownKey = shown ? `${shown.type}/${shown.id}` : '';
  const shownItem = useStore((s) => {
    if (!shown) return null;
    if (shown.type === 'route') {
      const route = s.getRoute(shown.id);
      return route && { name: route.name, text: routeText(route), parts: dayPoints(route.points, route.days) };
    }
    const past = s.getHike(shown.id);
    return past && { name: past.name, text: hikeText(past), parts: segments(s.hikePoints(shown.id)) };
  }, shownKey);

  // The phone cuts a line into tiles again whenever it changes. So the track is two lines: a long one that rarely changes, and its end.
  const { done, end } = useMemo(() => splitTrack(track), [track]);
  const hikeId = hike?.id;
  // While a hike is being recorded, only the last points still move a little, and those are in its end.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const trackLine = useMemo(() => walked(segments(done)), [hikeId, done.length]);
  const trackEnd = useMemo(() => walked(segments(end)), [end]);
  const shownLine = useMemo(
    () => (shown?.type === 'hike' ? walked : routeLines)(shownItem?.parts ?? []),
    [shownItem, shown?.type],
  );
  const routing = planned.status === 'routing';
  const planLine = useMemo(() => routeLines(planned.paths, routing), [planned.paths, routing]);
  /** A point of the plan that follows the mouse right now. Only in the browser. */
  const [dragged, setDragged] = useState<{ index: number; to: LngLat } | null>(null);
  /** The points of the plan, as if this one were let go. */
  const points = plan && dragged ? movePoint(plan, dragged.index, dragged.to).waypoints : plan?.waypoints;
  const heldAt = points?.[dragged?.index ?? movingPoint ?? -1];
  const isHeld = (at: LngLat) => !!heldAt && isSame(at, heldAt);
  const planDots = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (points ?? []).map((at) => ({
        type: 'Feature', properties: { size: heldAt && isSame(at, heldAt) ? 10 : 6 }, geometry: { type: 'Point', coordinates: at },
      })),
    }),
    [points, heldAt],
  );
  /** The sections that will be looked for again. */
  const draggedLine = !dragged || !points ? null : lines(
    points.slice(1).map((b, i) => [points[i], b]).filter((ends) => ends.some(isHeld))
      .map((ends) => ({ color: colors.route, points: ends.map(([lng, lat]) => ({ lng, lat })) })),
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
  /** Changes when there has to be a new map, which is not ready at first. */
  const mapKey = useMapRest(recording);
  const [lastKey, setLastKey] = useState(mapKey);
  if (lastKey !== mapKey) {
    setLastKey(mapKey);
    setMapReady(false);
  }
  /** The route that is being followed. It needs no window of its own during a recording. */
  const guided = useStore(() => getNavigation()?.target.id);
  // The app was closed during a recording, or iOS did it.
  useEffect(() => {
    if (store.activeHike()) setMap({ mapWhileRecording: true, follow: !getMap().plan });
  }, []);

  // One cheap look at the last known location, without turning GPS on.
  useEffect(() => {
    // A browser should only ask once the person taps the button.
    if (WEB || !visible || recording) return;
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
  }, [visible, recording]);

  /** What the map was moved to last, until the person moves it, and how much of it was covered then. */
  const fitted = useRef<{ points: NonNullable<typeof focus>; covered: number } | null>(null);
  const fitMap = useCallback((points: NonNullable<typeof focus>) => {
    const box = bounds(points);
    if (!box) return;
    fitted.current = { points, covered: covered.current };
    // Keep clear of what lies over the map: the menu and the sidebar.
    const top = insets.top + 50;
    const window = covered.current ? bottom + lower.current + covered.current + 30 : 0;
    const padding = wide
      ? { top, bottom: 70, left: sidebar + 40, right: 60 }
      : { top, bottom: Math.min(height - top - 90, Math.max(getMap().plan ? height * 0.5 : 170, window)), left: 40, right: 60 };
    const spot = box[0] === box[2] && box[1] === box[3];
    if (spot || (!WEB && Math.max(box[2] - box[0], box[3] - box[1]) < TINY)) {
      // The phone would zoom in to a hike of a few metres until nothing is left to see. The web version knows a limit.
      // A saved place is shown from close by. What was searched for can be a whole town, and keeps the zoom unless the map is far away.
      const now = lastView?.zoom ?? 0;
      const zoom = !spot ? 16 : getMap().selectedPlace ? Math.max(CLOSE, now) : now >= 11 ? now : 14;
      const offset: [number, number] = [(padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2];
      const center: LngLat = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      camera.current?.jumpTo(WEB ? { center, zoom, ...{ offset } } : { center: middleFor(center, zoom, offset), zoom });
    } else camera.current?.fitBounds(box, { padding, duration: 0 });
  }, [wide, sidebar, height, insets.top, bottom]);
  useEffect(() => {
    if (!focus || !mapReady) return;
    positioned = true;
    fitMap(focus);
    setMap({ focus: null });
  }, [focus, mapReady, fitMap]);
  /** The page of a hike is only as tall as it wants to be a moment after it opened. */
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const refit = () => {
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      const last = fitted.current;
      if (last && !wide && last.covered !== covered.current && (getMap().shown || getMap().selectedPlace) && !getMap().follow) fitMap(last.points);
    }, 120);
  };

  // GPS only runs while the map is on screen and follows the location. During a recording, its
  // positions are used instead of a second GPS request.
  const watch = permission && visible && follow && !recording && !numbers;
  useEffect(() => {
    if (!watch) return;
    return watchPosition(setWatched, (e) => {
      setMap({ follow: false });
      Alert.alert('No location', e.message);
    });
  }, [watch]);
  const me = (recording ? (here ?? track.at(-1)) : undefined) ?? watched;

  // A recording also begins to follow. If the map still shows a whole country, the location comes closer once.
  useEffect(() => {
    if (follow && (lastView ?? START).zoom < 11) zoomIn.current = true;
  }, [follow]);

  const turning = turn && follow && visible && !numbers;
  const lat = me?.lat;
  const lng = me?.lng;
  const showMe = useCallback(() => {
    if (lat === undefined || lng === undefined) return;
    // Beside or above what lies over the map.
    const offset: [number, number] = !covered.current ? [0, 0] : wide ? [(sidebar + 12) / 2, 0] : [0, -(covered.current + lower.current + 12) / 2];
    const zoom = zoomIn.current ? Math.max(14, lastView?.zoom ?? 0) : (lastView?.zoom ?? 14);
    if (WEB) camera.current?.jumpTo({ center: [lng, lat], zoom, ...{ offset } });
    else camera.current?.jumpTo({ center: turning ? [lng, lat] : middleFor([lng, lat], zoom, offset), zoom });
    positioned = true;
    zoomIn.current = false;
  }, [lat, lng, wide, sidebar, turning]);
  // The compass only runs in this mode, and small movements do not redraw the map.
  useEffect(() => {
    if (!turning) return;
    let stopped = false;
    let shownHeading = -999;
    let subscription: Location.LocationSubscription | undefined;
    Location.watchHeadingAsync(({ trueHeading, magHeading }) => {
      const heading = trueHeading >= 0 ? trueHeading : magHeading;
      const change = Math.abs(((heading - shownHeading + 540) % 360) - 180);
      if (stopped || change < 8) return;
      shownHeading = heading;
      turnMap(camera, heading);
    })
      .then((s) => {
        if (stopped) s.remove();
        else subscription = s;
      })
      .catch((e) => console.warn('No compass:', e));
    return () => {
      stopped = true;
      subscription?.remove();
      turnMap(camera, 0);
    };
  }, [turning]);

  const place = places.find((p) => p.id === selectedPlace);

  const nights = plan && points
    ? [...plan.overnight].sort((a, b) => a - b).map((i) => points[i])
    : shown?.type === 'route'
      ? (shownItem?.parts ?? []).slice(0, -1).map((day): LngLat => [day[day.length - 1].lng, day[day.length - 1].lat])
      : [];

  const tapPlan = (at: LngLat) => {
    const current = getMap().plan;
    if (current) setMap({ plan: { ...current, ...tap(current, at, lastView?.zoom ?? 14) }, selectedPlace: null });
  };
  /** Makes room for a place or spot that was clicked. Returns false if it has to wait. */
  const leavePage = () => {
    if (BUSY.includes(path)) return false;
    if (pageOpen) closePages();
    return true;
  };
  /** Puts the place that is being moved here. Returns false if there is none. */
  const putPlace = ([lng, lat]: LngLat) => {
    const id = getMap().moving;
    const old = id && store.getPlace(id);
    if (!old) return false;
    store.savePlace({ ...old, lat, lng, rough: null });
    setMap({ selectedPlace: id });
    return true;
  };
  /** A plan only grows while it is in front, not behind another window. */
  const planWaits = !!plan && (pagesShown || searchWindow || !!candidate || !!shown);
  /** The point of the plan at this spot that can be moved, or -1. */
  const pointAt = (at: LngLat) => {
    const current = planWaits ? null : getMap().plan;
    return current ? heldPoint(current, at, lastView?.zoom ?? 14) : -1;
  };
  /** Puts the point of the plan that is being moved here. Returns false if there is none. */
  const putPoint = (at: LngLat, index = getMap().movingPoint) => {
    const current = planWaits ? null : getMap().plan;
    if (!current || index === null) return false;
    setMap({ plan: { ...current, ...movePoint(current, index, at) }, selectedPlace: null });
    return true;
  };
  /** Moves a point of the plan with the mouse. `to` is null if that was interrupted. */
  const dragPoint = (from: LngLat, to: LngLat | null, done: boolean) => {
    const index = dragged?.index ?? pointAt(from);
    if (index < 0) return;
    setDragged(done || !to ? null : { index, to });
    if (done && to) putPoint(to, index);
  };
  /** Shows the name of a place, or hides it again. All windows stay as they are. While planning, the place also joins the route. */
  const pressPlace = (p: Place) => {
    const at: LngLat = [p.lng, p.lat];
    if (putPlace(at) || putPoint(at)) return;
    const again = getMap().selectedPlace === p.id;
    if (!planWaits) tapPlan(at);
    setMap(again ? { selectedPlace: null } : {
      selectedPlace: p.id,
      nameSide: lastView ? nameSide(at, lastView, { width, height, top: insets.top }) : 'bottom',
    });
  };
  const pressMap = ([lng, lat]: LngLat) => {
    const zoom = lastView?.zoom ?? 14;
    Keyboard.dismiss();
    setSportsOpen(false);
    if (putPlace([lng, lat]) || putPoint([lng, lat])) return;
    const current = planWaits ? null : getMap().plan;
    // The symbols are smaller than a finger, so a tap right next to one means it too. A plan needs the exact spot.
    const near = !current && places[nearest(places, [lng, lat], zoom)];
    if (near) return pressPlace(near);
    const spots = [
      ...stops.map((s) => ({ lat: s.lat, lng: s.lng, name: s.name, stop: s })),
      ...articles.map((a) => ({ lat: a.lat, lng: a.lng, name: a.title, article: a })),
    ];
    const spot = spots[nearest(spots, [lng, lat], zoom)];
    // Points of the plan come first, since they can be at the same spot.
    if (spot && !(current && tappedPoint(current, [lng, lat], zoom) > 0)) {
      if (!leavePage()) return;
      closeWindows();
      setMap({ selectedPlace: null, candidate: spot });
      return;
    }
    if (current) return tapPlan([lng, lat]);
    const line = !plan && saved[nearestLine(saved.map((l) => l.parts), [lng, lat], zoom)];
    // No window closes by a tap next to it, only the name of a place goes.
    if (!line && getMap().selectedPlace) setMap({ selectedPlace: null });
    if (!line || !leavePage()) return;
    fitted.current = null;
    closeWindows();
    setMap({ shown: { type: line.type, id: line.id }, selectedPlace: null, candidate: null });
  };
  const longPressMap = ([lng, lat]: LngLat) => {
    if (putPlace([lng, lat]) || putPoint([lng, lat])) return;
    if (getMap().plan) {
      const index = pointAt([lng, lat]);
      if (index >= 0) setMap({ movingPoint: index, selectedPlace: null });
      return;
    }
    if (!leavePage()) return;
    closeWindows();
    setMap({ selectedPlace: null, candidate: { lat, lng, name: '' } });
  };
  const locate = () =>
    attempt('No location', async () => {
      await askForPosition();
      setPermission(true);
      // Every tap shows the location, and moving the map ends following. On the phone, a second tap turns the map with the compass.
      if (follow) {
        setTurn(!WEB && !turn);
        showMe();
      } else {
        zoomIn.current = true;
        setTurn(false);
      }
      setMap({ follow: true, mapWhileRecording: true });
    });
  const openSearch = () => {
    setSearching(true);
    // Browsers on phones only open the keyboard during the tap itself.
    field.current?.focus();
  };
  const pick = (hit: Hit) => {
    Keyboard.dismiss();
    closeWindows();
    const { own, name, detail, lat, lng } = hit;
    // A search can help to find the new spot of a place.
    if (getMap().moving) return setMap({ focus: [hit] });
    if (own) return router.push(`/${own.type}/${own.id}`);
    if (pageOpen) closePages();
    // While planning, a search only moves the map.
    setMap({ selectedPlace: null, candidate: getMap().plan ? null : { lat, lng, name, detail }, focus: [hit] });
  };
  /** Goes straight to a name that only one place has. Otherwise the person chooses. */
  const search = async (jump: boolean) => {
    if (!searchWindow) return;
    const hits = await found.search();
    if (jump && hits && isSure(hits, query)) pick(hits[0]);
  };
  const saveCandidate = () => {
    if (!candidate) return;
    setMap({ candidate: null });
    router.push({
      pathname: '/place/[id]',
      params: { id: 'new', lat: String(candidate.lat), lng: String(candidate.lng), name: candidate.name },
    });
  };

  const [starting, setStarting] = useState(false);
  const record = async (sport: Sport) => {
    if (starting) return;
    setSportsOpen(false);
    setStarting(true);
    await attempt('Could not start recording', async () => {
      await startHike(sport);
      showRecording();
    });
    setStarting(false);
  };

  const startPlan = (from: LngLat[] = []) => {
    // Keep an unfinished plan instead of silently dropping it.
    if (!getMap().plan) setMap({ plan: { routeId: null, sport: toSport(store.getSetting('planSport')), waypoints: from, overnight: [] }, shown: null, selectedPlace: null, candidate: null });
  };

  const openPlan = () => {
    if (pageOpen) closePages();
    closeWindows();
    // The map must not move to each new position while points are tapped on it.
    setMap({ candidate: null, shown: null, movingPoint: null, mapWhileRecording: true, follow: false, ...(numbers && me && { focus: [me] }) });
    // On the way, the next route starts here.
    startPlan(recording && me ? [[me.lng, me.lat]] : []);
    setPlanSmall(false);
  };
  const addToPlan = () => {
    if (!candidate) return;
    startPlan();
    const current = getMap().plan!;
    setMap({ plan: { ...current, waypoints: [...current.waypoints, [candidate.lng, candidate.lat]] }, candidate: null });
  };
  /** What is known about the spot from Wikipedia or a timetable. */
  let about: ReactNode = null;
  if (candidate && (candidate.article || stop)) {
    const button = plan ? (
      <Button title="Add to route" onPress={addToPlan} />
    ) : (
      <Button title="Save place" onPress={saveCandidate} />
    );
    const close = () => setMap({ candidate: null });
    about = stop ? (
      <StopPanel
        stop={stop}
        lines={departures}
        problem={noDepartures}
        chosen={chosenLine}
        onChoose={(line) => setChosen(line === null ? null : { stop, line })}
        onClose={close}
      >
        {!plan && !hike && <Button title="Plan from here" kind="primary" onPress={addToPlan} />}
        {button}
      </StopPanel>
    ) : (
      <ArticlePanel article={candidate.article!} onClose={close}>{button}</ArticlePanel>
    );
  }
  /** One line for what is chosen on the map, or for the plan. */
  let chosenItem: ReactNode = null;
  const movingPlace = moving && places.find((p) => p.id === moving);
  if (movingPlace) {
    chosenItem = (
      <SmallWindow title={movingPlace.name} detail="Tap where it is on the map" onPress={() => {}} onClose={() => setMap({ moving: null })} />
    );
  } else if (plan && movingPoint !== null) {
    chosenItem = (
      <SmallWindow title="Move the point" detail="Tap where it should go" onPress={() => {}} onClose={() => setMap({ movingPoint: null })} />
    );
  } else if (candidate) {
    chosenItem = (
      <SmallWindow
        title={candidate.name || 'Selected spot'}
        detail={candidate.detail || `${candidate.lat.toFixed(5)}, ${candidate.lng.toFixed(5)}`}
        onPress={saveCandidate}
        onClose={() => setMap({ candidate: null })}
      >
        <Button title="Save place" kind="primary" tight onPress={saveCandidate} />
      </SmallWindow>
    );
  } else if (place && !plan) {
    chosenItem = (
      <SmallWindow
        title={place.name}
        detail={place.note || lists.find((l) => l.id === place.listId)?.name}
        onPress={() => router.push(`/place/${place.id}`)}
        onClose={() => setMap({ selectedPlace: null })}
      />
    );
  } else if (shown && shownItem && !(hike && guided === shown.id)) {
    const open = () => router.push(`/${shown.type}/${shown.id}`);
    chosenItem = (
      <SmallWindow title={shownItem.name} detail={shownItem.text} onPress={open} onClose={() => setMap({ shown: null })} />
    );
  } else if (plan) {
    chosenItem = (
      <SmallWindow title="Plan a route" detail={planText(plan, planned)} onPress={openPlan} onClose={closePlan}>
        {plan.waypoints.length > 0 && <UndoItem plan={plan} />}
        <MenuItem label="Layers" icon="layers-outline" onPress={() => setLayersOpen(true)} />
      </SmallWindow>
    );
  }

  /**
   * Public transport goes below the names. The street map is not ours and has no such layer. The browser finds its names anyway, and on the
   * phone everything stays on top there. The phone closes the app if a layer loses its `beforeId`, so the layers get a new `key` instead.
   */
  const below = WEB || basemap !== 'street' ? NAMES : undefined;
  /** Black windows need an edge there. */
  const edge = basemap === 'black' && local.edge;
  /** Below the buttons and above the windows, so that it is never covered by a low one. */
  const scale = <Scale dark={bar === 'dark'} />;
  const position = <PositionButton active={follow} found={!!me} turning={turning} onPress={locate} />;
  const map = (
    <MapView
      key={mapKey}
      style={StyleSheet.absoluteFill}
      mapStyle={mapStyle(basemap, dim, basemap === 'official' ? official : photos, services)}
      logo={false}
      preferredFramesPerSecond={30}
      // Always points north, and a tap turns the map back. The library draws it, so turning the map does not wake the app.
      compass
      compassHiddenFacingNorth={false}
      compassPosition={{ top: ornaments, right: 14 }}
      attributionPosition={{ top: ornaments, left: 14 }}
      onPress={(e) => pressMap(e.nativeEvent.lngLat)}
      onLongPress={(e) => longPressMap(e.nativeEvent.lngLat)}
      onRegionWillChange={(e) => {
        // Dragging the map ends following.
        if (!e.nativeEvent.userInteraction) return;
        positioned = true;
        fitted.current = null;
        if (getMap().follow) setMap({ follow: false });
      }}
      onRegionDidChange={(e) => {
        const { center, zoom, pitch, bounds: box } = e.nativeEvent;
        lastView = { center, zoom };
        setScale(zoom, center[1], pitch);
        setDetail(metresPerPoint(zoom, center[1]));
        setIcon(iconSize(zoom));
        setPhotos((now) => nextPhotos(now, center, box, zoom));
        setOfficial(officialAt(center));
        if (isDrawn(basemap)) {
          const next = nextServices(services, box, zoom);
          if (next !== null && next !== services) {
            setServices(next);
            store.setSetting(SERVICES, next);
          }
        }
        if (places.length > MANY_PINS) setView(box);
        lookForArticles(box, zoom);
        lookForStops(box, zoom);
        lookForRailways(zoom);
      }}
      // On the phone the size changes only after zooming, because this would wake the app for every frame.
      {...(WEB && {
        onRegionIsChanging: ({ nativeEvent: { zoom, pitch } }: { nativeEvent: { zoom: number; pitch: number } }) => {
          setIcon(iconSize(zoom));
          setScale(zoom, lastView?.center[1] ?? START.center[1], pitch);
        },
      })}
      // The map library of the phone has nothing like that, so there a long press takes the point and a tap puts it down.
      {...(WEB && { canDrag: (at: LngLat) => pointAt(at) >= 0, onDrag: dragPoint })}
      // Not only when all tiles are there: with a slow signal, a tap in a list would do nothing for a while.
      onDidFinishLoadingStyle={() => setMapReady(true)}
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
              // New layers go on top, so one that is turned on later would cover the route.
              beforeId="railways-edge"
            />
          </RasterSource>
        );
      })}
      {/* Always there, because the layers above go below it. */}
      <RailwayLines key={`railways-${below}`} data={railways} visible={showsStops} faint={!!stop} beforeId={below} />
      <GeoJSONSource key={`stop-lines-${below}`} id="stop-lines" data={stopLines}>
        <Layer id="stop-lines-edge" beforeId={below} type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': '#fff', 'line-width': 6 }} />
        <Layer id="stop-lines" beforeId={below} type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': ['get', 'color'], 'line-width': 3.5 }} />
      </GeoJSONSource>
      {/* Always there too. Thinner than what is chosen. */}
      <GeoJSONSource id="saved" data={savedLines}>
        {/* The trail below stays visible, and the chosen hike stands out. The edge is only beside the line, or it would shine through. */}
        <Layer id="saved-edge" type="line" layout={{ 'line-join': 'round' }} paint={{ 'line-color': '#000', 'line-width': 1, 'line-gap-width': 3, 'line-opacity': 0.55 }} />
        <Layer id="saved" type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.7 }} />
      </GeoJSONSource>
      {/* Always there as well, because what appears later would go on top. */}
      <RouteLine id="shown" data={shownItem ? shownLine : NO_LINES} planned={shown?.type === 'route'} />
      <RouteLine id="plan" data={plan ? planLine : NO_LINES} planned />
      <RouteLine id="track" data={hike ? trackLine : NO_LINES} />
      <RouteLine id="track-end" data={hike ? trackEnd : NO_LINES} goesOn={done.length > 1} />
      {draggedLine && (
        <GeoJSONSource id="plan-dragged" data={draggedLine}>
          <Layer id="plan-dragged" type="line" beforeId="plan-dots" paint={{ 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [2, 1.5] }} />
        </GeoJSONSource>
      )}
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
        <GeoJSONSource key={`stops-${below}`} id="stops" data={stopIcons}>
          <Layer
            id="stops"
            beforeId={below}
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
            paint={{ 'circle-radius': ['get', 'size'], 'circle-color': '#fff', 'circle-stroke-color': colors.route, 'circle-stroke-width': 3 }}
          />
        </GeoJSONSource>
      )}
      {pinsNear(places, view, (p) => p.id === selectedPlace || p.id === moving).map((p) => {
        const list = lists.find((l) => l.id === p.listId);
        return (
          <Marker
            key={p.id}
            id={p.id}
            lngLat={[p.lng, p.lat]}
            onPress={() => pressPlace(p)}
          >
            <View
              accessibilityLabel={p.rough ? `${p.name}, roughly here` : p.name}
              style={[local.pin, !!p.rough && { opacity: 0.5 }, (p.id === selectedPlace || p.id === moving) && { transform: [{ scale: 1.5 }] }]}
            >
              <Text style={{ fontSize: icon, lineHeight: icon + 4 }}>{list?.emoji || '📍'}</Text>
            </View>
          </Marker>
        );
      })}
      {place && (
        <Marker
          key={`name-${place.id}-${side}`}
          id="name"
          lngLat={[place.lng, place.lat]}
          onPress={WEB ? undefined : () => setMap({ selectedPlace: null })}
          anchor={side}
          offset={[side.endsWith('left') ? -20 : side.endsWith('right') ? 20 : 0, side.startsWith('top') ? 20 : -20]}
        >
          <View style={[styles.card, edge, local.name]}>
            <Text style={styles.strong} numberOfLines={2}>{place.name}</Text>
            {!!place.rough && <Text style={styles.small}>Only roughly here</Text>}
          </View>
        </Marker>
      )}
      {nights.map((at, i) => (
        // In the browser, the map below takes the click, because it also has to drag the point.
        <Marker key={`night-${i}`} id={`night-${i}`} lngLat={at} onPress={WEB ? undefined : () => putPoint(at) || tapPlan(at)}>
          <View accessibilityLabel={`End of day ${i + 1}`} style={[local.night, isHeld(at) && { transform: [{ scale: 1.4 }] }]}>
            <Text style={[styles.text, { fontWeight: STRONG, color: '#000' }]}>{i + 1}</Text>
          </View>
        </Marker>
      ))}
      {candidate && (
        <Marker id="candidate" lngLat={[candidate.lng, candidate.lat]}>
          <View style={stop ? local.stop : local.candidate} />
        </Marker>
      )}
      {me && (
        <Marker id="me" lngLat={[me.lng, me.lat]} onPress={WEB ? undefined : () => pressMap([me.lng, me.lat])}>
          <View accessibilityLabel="Your location" style={local.me} />
        </Marker>
      )}
      {/* On the phone, it lies beside the map instead. */}
      <Corner>
        {position}
        <View style={local.scale} pointerEvents="none">{scale}</View>
      </Corner>
    </MapView>
  );

  /**
   * The keyboard of a page leaves no room for the menu. A field that is not displayed closes its keyboard, not even for a
   * moment may that happen. So the menu only turns invisible.
   */
  const away = keyboard && !searching;
  /** Nothing covers the numbers. */
  const onlyNumbers = numbers && !pagesShown && !searchWindow;
  /** On both sides of the words of the menu, so that they fit in one line on narrow screens. */
  const beside = width < 340 ? 4 : width < (MOUSE ? 370 : 390) ? 7 : 12;
  const openSports = () => {
    if (!leavePage()) return;
    closeWindows();
    setMap({ mapWhileRecording: true, candidate: null });
    setSportsOpen(true);
  };
  /** During a recording, the banner and the circle switch between the map and the numbers. Before one, the circle asks what it is. */
  const pressRecord = () => {
    if (!hike) return sports ? setSportsOpen(false) : openSports();
    if (pageOpen) closePages();
    closeWindows();
    showRecording(onlyNumbers);
  };
  const pickSport = (sport: Sport) => {
    if (!hike) return void record(sport);
    setSportsOpen(false);
    void attempt('Could not change the sport', () => changeSport(sport));
  };
  // There is only one window. A plan waits behind the others, and becomes small when they close, so that the map is free then.
  const other = searchWindow || pagesShown || layers || sports || !!about || (!!plan && !!shown);
  // Only at the moment when another one opens. A tap on "plan" makes it large again while that one still closes.
  const [behind, setBehind] = useState(other);
  if (behind !== other) {
    setBehind(other);
    if (other && plan) setPlanSmall(true);
  }
  const planWindow = !!plan && !numbers && !planSmall && !other && movingPoint === null;
  // A page that opens ends a plan without any point. Not one that begins while the page still closes.
  useEffect(() => {
    if (pagesShown && getMap().plan?.waypoints.length === 0) setMap({ plan: null });
  }, [pagesShown]);
  // A window over the numbers would be a second one, so the map comes back with it.
  const overNumbers = numbers && (pagesShown || searchWindow);
  useEffect(() => {
    if (overNumbers) setMap({ mapWhileRecording: true });
  }, [overNumbers]);
  const details = !searchWindow && !pagesShown && !layers && !sports && !numbers && !planWindow && (about || chosenItem);
  /** The open window, by name. A swipe or a button makes it taller. */
  const openWindow = searchWindow ? '' : pagesShown ? path : layers ? 'layers' : planWindow ? 'plan' : about ? 'about' : '';
  const [tallWindow, setTallWindow] = useState('');
  if (tallWindow && tallWindow !== openWindow) setTallWindow('');
  // What was chosen in a tall list is somewhere below it.
  if (tallWindow && focus && (selectedPlace || path === '/hikes') && !wide) setTallWindow('');
  /** On a computer, a window beside the map takes the whole height if it needs it. */
  const free = WEB && wide;
  const tall = !!tallWindow && !free;
  const upper = useRef(0);
  const makeTall = (to: boolean) => setTallWindow(to ? openWindow : '');
  /**
   * All windows are as tall as each other at first, so that nothing jumps from one to the next and the map stays in view. In a low browser they take a
   * bit more. Only what is short may be lower: a stop, and a plan that waits for its first points.
   */
  const space = height - insets.top - 12 - bottom - room;
  const low = Math.round(Math.max(space * 0.56, Math.min(LOW, space * 0.62)));
  const fixed = !free && !keyboard && (pagesShown || layers || (planWindow && plan.waypoints.length > 1));
  const full = (WEB ? `calc(100% - ${TALL_BUTTON}px)` : '100%') as '100%';
  const smaller = () => {
    const [, type, id] = path.match(/^\/(route|hike|place)\/([^/]+)$/) ?? [];
    if (pagesShown) {
      if (type === 'place' && id !== 'new') setMap({ selectedPlace: id });
      else if (type === 'route' || type === 'hike') setMap({ shown: { type, id }, selectedPlace: null, candidate: null, focus: fitted.current?.points ?? null });
      closePages();
    } else if (layers) setLayersOpen(false);
    else if (planWindow) setPlanSmall(true);
    else setMap({ candidate: null });
  };
  const empty = !planWindow && !searchWindow && !pagesShown && !layers && !details;
  /** The window stands on the menu. While something is typed on a page, the menu is not there. */
  const joined = !empty && !away;
  /** The scale ends above the menu, or above a window that is not beside the map. */
  const fitScale = useCallback(() => {
    setScaleRoom(height - insets.top - SCALE - bottom - lower.current - (wide ? 0 : covered.current) - 16);
  }, [wide, height, bottom, insets.top]);
  useEffect(fitScale, [fitScale, room, empty]);
  useEffect(() => {
    if (empty) covered.current = 0;
    if (follow && visible) showMe();
    // Once more when the map has loaded, because it cannot move before that, and when the last window is closed.
  }, [follow, visible, showMe, mapReady, empty]);
  return (
    <View style={styles.screen}>
      {!WEB && <StatusBar style={bar} />}
      {numbers ? <RecordScreen hike={hike} points={track} room={bottom + room} /> : map}
      {!WEB && !numbers && (
        <View style={[local.position, { top: insets.top + 12 + COMPASS + 10 }]} pointerEvents="box-none">
          {position}
          <View style={local.below} pointerEvents="none">{scale}</View>
        </View>
      )}
      <KeyboardAvoidingView
        style={[local.over, { top: insets.top + 12, bottom }]}
        pointerEvents="box-none"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={8}
      >
        <View
          style={local.upper}
          pointerEvents="box-none"
          onLayout={(e) => {
            upper.current = e.nativeEvent.layout.height;
          }}
        >
          {hint && !details && !numbers && <Text style={[styles.small, styles.card, edge, local.hint]}>{hint}</Text>}
          {WEB && !wide && !!openWindow && !keyboard && <TallButton tall={tall} onTall={makeTall} />}
          <Sheet
            swipes={!!openWindow && !keyboard}
            button={openWindow === '/hikes'}
            tall={tall}
            onTall={makeTall}
            onSmaller={smaller}
            // Beside the map it is as tall as it needs to be already, and can only be pulled down.
            max={() => (free ? covered.current : upper.current - (WEB ? TALL_BUTTON : 0))}
            onHeight={(h) => {
              covered.current = h;
              fitScale();
              // The page of the hike, the list it was chosen in, or the line that is left of it.
              if (!tall && (!openWindow || getMap().selectedPlace || /^\/(route\/|hike)/.test(openWindow))) refit();
            }}
            style={[
              styles.card,
              edge,
              { width: wide ? sidebar : '100%' },
              joined && local.window,
              // The phone counts a minHeight in percent from the space with the menu, and pushes the window under the clock.
              WEB ? { minHeight: tall ? full : 0 } : tall && { flexGrow: 1 },
              fixed && !tall && { height: low },
              { maxHeight: searchWindow && seenHeight ? seenHeight - MENU - 24 : tall ? full : free || keyboard ? '100%' : low },
              WEB && local.web,
              empty && { display: 'none' },
            ]}
          >
            {planWindow && <PlanPanel key="plan" plan={plan} route={planned} followTrails={followTrails} />}
            {/* Stays mounted while closed, because it holds the navigation. */}
            <View key="pages" id="pages" style={[local.pages, !WEB && { height: pageHeight }, !pagesShown && { display: 'none' }]}>
              {/* The pages are not at the edge of the screen. */}
              <SafeAreaInsetsContext.Provider value={NO_INSETS}>{pages}</SafeAreaInsetsContext.Provider>
            </View>
            {searchWindow && (
              <View key="search" style={{ flexShrink: 1 }}>
                <SearchPanel {...found} onPick={pick} onMore={() => void search(false)} />
              </View>
            )}
            {layers && (
              <View key="layers" style={[styles.window, { flexShrink: 1, paddingBottom: 0 }]}>
                <WindowTitle title="Layers" onBack={openPlan} onClose={() => setLayersOpen(false)} />
                <SheetScroll style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 14, paddingBottom: 16 }}><MapChoice /></SheetScroll>
              </View>
            )}
            {details && <View key="details" style={[!!about && styles.window, { flexShrink: 1 }, tall && { flexGrow: 1 }]}>{details}</View>}
          </Sheet>
        </View>
        <View
          style={local.lower}
          pointerEvents="box-none"
          onLayout={(e) => {
            lower.current = e.nativeEvent.layout.height;
            setRoom(lower.current);
          }}
        >
          <View pointerEvents={away ? 'none' : 'auto'} style={[styles.card, edge, { width: wide ? sidebar : '100%' }, joined && local.menu, away && local.away]}>
          {/* Stays there as long as the hike lasts. Only while something is typed on a page, there is no room for it. */}
          {hike && !away && <RecordBanner hike={hike} points={track} open={onlyNumbers} onPress={pressRecord} />}
          {sports && !searching && !away && <SportButtons now={hike ? toSport(hike.sport) : null} onPick={pickSport} />}
          <View role="navigation" style={local.bar}>
            {!searching && (
              <>
                <PageItem href="/settings" label="Settings" icon="settings-outline" onOpen={closeWindows} />
                <PageItem href="/places" label="Places" room={beside} onOpen={closeWindows} />
                <PageItem href="/hikes" label="Hikes" room={beside} onOpen={closeWindows} />
                <MenuItem label="Plan" room={beside} active={planWindow || layers} waiting={plan?.waypoints.length && other && !layers ? 'An unfinished plan is waiting' : undefined} onPress={() => (planWindow ? setPlanSmall(true) : openPlan())} />
                <MenuItem label="Search" room={beside} onPress={openSearch} />
              </>
            )}
            {/* In the browser it is always there, because only what is there can open the keyboard. */}
            {(WEB || searching) && (
              <View style={searching ? local.field : local.away} pointerEvents={searching ? 'auto' : 'none'} aria-hidden={!searching}>
                <TextInput
                  ref={field}
                  autoFocus={!WEB}
                  tabIndex={searching ? 0 : -1}
                  accessibilityLabel="Search the map"
                  placeholder="search"
                  placeholderTextColor={colors.muted}
                  value={query}
                  onChangeText={setQuery}
                  onFocus={() => setSearching(true)}
                  onBlur={() => !query.trim() && closeSearch()}
                  onKeyPress={(e) => e.nativeEvent.key === 'Escape' && closeSearch()}
                  onSubmitEditing={() => void search(true)}
                  returnKeyType="search"
                  // The phone would change names of places to words it knows.
                  autoCorrect={false}
                  spellCheck={false}
                  autoCapitalize="words"
                  style={[styles.text, local.search, local.noRing]}
                />
              </View>
            )}
            {searching && <CloseButton onPress={closeSearch} />}
            {canRecord && !searching && <RecordButton recording={!!hike} open={onlyNumbers || sports} busy={starting} onPress={pressRecord} onSports={openSports} />}
          </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const local = StyleSheet.create({
  position: { position: 'absolute', right: 12, alignItems: 'flex-end', gap: 14 },
  below: { marginTop: 18, marginRight: 2 },
  /** In the browser. The buttons for zooming are in between, and belong to the library. */
  scale: { position: 'absolute', right: 14, top: '100%', marginTop: 32 },
  /** The menu and the sidebar float over the map and are only as tall as their content. */
  over: { position: 'absolute', left: 12, right: 12, alignItems: 'flex-start' },
  upper: { flex: 1, width: '100%', justifyContent: 'flex-end', gap: 12 },
  lower: { width: '100%' },
  edge: { borderWidth: 1, borderColor: colors.line },
  /** The window and the menu are one card. Each cuts off its shadow where the other begins. */
  window: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottomWidth: 0, ...(WEB && ({ clipPath: 'inset(-20px -20px 0 -20px)' } as object)) },
  menu: {
    borderTopLeftRadius: 0, borderTopRightRadius: 0, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
    ...(WEB && ({ clipPath: 'inset(0 -20px -20px -20px)' } as object)),
  },
  away: { position: 'absolute', opacity: 0 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 4 },
  field: { flex: 1, minWidth: 0, marginHorizontal: 4 },
  /** The field is only there while it is used, so it needs no ring around it. */
  /** The browser moves the edge of the window, the phone does it by itself. */
  web: WEB ? ({ flexShrink: 1, transitionProperty: 'min-height, max-height', transitionDuration: '180ms' } as object) : {},
  noRing: WEB ? ({ outlineStyle: 'none' } as object) : {},
  search: { width: '100%', height: CONTROL, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.fill },
  /** In the web version, useFit sets the height to that of the page. It only counts where a window is as tall as it wants to be. */
  pages: { height: 600, minHeight: 200, flexGrow: 1, flexShrink: 1000, overflow: 'hidden' },
  hint: { alignSelf: 'flex-start', backgroundColor: colors.background, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 },
  /** Larger than the icon, so that it is easy to hit. */
  /** The name of a place, above its symbol. Only says what it is. */
  name: { maxWidth: 260, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  pin: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  me: { width: 20, height: 20, borderRadius: 10, borderWidth: 3, borderColor: '#fff', backgroundColor: '#1a73e8' },
  night: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: '#000', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  /** A frame around its symbol. */
  stop: { width: 34, height: 34, borderRadius: 11, borderWidth: 4, borderColor: '#000' },
  candidate: { width: 20, height: 20, borderRadius: 10, borderWidth: 4, borderColor: '#fff', backgroundColor: '#000' },
});
