import {
  AttributionControl, Map as GlMap, Marker as GlMarker, NavigationControl, setWorkerUrl, type LayerSpecification,
  type LngLatBoundsLike, type PositionAnchor, type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Children, createContext, isValidElement, useContext, useEffect, useImperativeHandle, useRef, useState,
  type ReactElement, type ReactNode, type Ref,
} from 'react';
import { createPortal } from 'react-dom';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { NAMES } from '../../lib/hikingMap';
import { colors, styles } from '../ui';

/** The parts of the native map library that this app uses, on top of its browser version. */
export type LngLat = [number, number];
export interface CameraRef {
  /** `offset`: how far from the middle of the map, in screen points. Only in the browser. */
  jumpTo: (o: { center: LngLat; zoom?: number; bearing?: number; offset?: [x: number, y: number] }) => void;
  fitBounds: (
    box: [number, number, number, number],
    o: { padding: { top: number; bottom: number; left: number; right: number }; duration: number },
  ) => void;
}

setWorkerUrl(`${process.env.EXPO_BASE_URL ?? ''}/vendor/maplibre-gl-worker.mjs`);

/** `version` counts loaded styles, since a new style drops all added sources. `corner` holds the buttons of the app. */
interface Shown { map: GlMap; version: number; corner: HTMLElement }
const MapContext = createContext<Shown | null>(null);
/** The last position, so that the first view needs no extra jump. */
let start: { center: LngLat; zoom: number } = { center: [10.5, 47.6], zoom: 6 };

type PointEvent = { nativeEvent: { lngLat: LngLat } };
interface MapProps {
  style?: StyleProp<ViewStyle>;
  mapStyle: StyleSpecification | string;
  onPress?: (e: PointEvent) => void;
  onLongPress?: (e: PointEvent) => void;
  onRegionWillChange?: (e: { nativeEvent: { userInteraction: boolean } }) => void;
  onRegionIsChanging?: (e: { nativeEvent: { zoom: number } }) => void;
  onRegionDidChange?: (e: { nativeEvent: { center: LngLat; zoom: number; bounds: [number, number, number, number] } }) => void;
  onDidFinishLoadingMap?: () => void;
  children?: ReactNode;
  [unused: string]: unknown;
}

export function Map({ style, mapStyle, children, ...events }: MapProps) {
  const container = useRef<HTMLDivElement>(null);
  const latest = useRef(events);
  const shownStyle = useRef(mapStyle);
  const [state, setState] = useState<Shown | null>(null);
  useEffect(() => {
    latest.current = events;
  });

  useEffect(() => {
    const map = new GlMap({
      container: container.current!, style: shownStyle.current, ...start, attributionControl: false, fadeDuration: 0,
    });
    map.addControl(new AttributionControl({ compact: true }), 'top-right');
    const corner = document.createElement('div');
    corner.className = 'corner';
    map.addControl({ onAdd: () => corner, onRemove: () => corner.remove() }, 'top-right');
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    const point = (e: { lngLat: { lng: number; lat: number } }) => ({
      nativeEvent: { lngLat: [e.lngLat.lng, e.lngLat.lat] as LngLat },
    });
    map.on('style.load', () => setState((s) => ({ map, corner, version: (s?.version ?? 0) + 1 })));
    const report = () => {
      const [[w, s], [e, n]] = map.getBounds().toArray();
      latest.current.onRegionDidChange?.({ nativeEvent: { ...start, bounds: [w, s, e, n] } });
    };
    map.once('load', () => {
      latest.current.onDidFinishLoadingMap?.();
      // Like on the phone, the first view is reported too.
      report();
    });
    map.on('movestart', (e) => latest.current.onRegionWillChange?.({ nativeEvent: { userInteraction: !!e.originalEvent } }));
    map.on('zoom', () => latest.current.onRegionIsChanging?.({ nativeEvent: { zoom: map.getZoom() } }));
    map.on('moveend', () => {
      const { lng, lat } = map.getCenter();
      start = { center: [lng, lat], zoom: map.getZoom() };
      report();
    });

    // A long press, or a right click with a mouse.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pressed = false;
    const cancel = () => clearTimeout(timer);
    const press = (e: { lngLat: { lng: number; lat: number } }) => {
      cancel();
      pressed = false;
      timer = setTimeout(() => {
        pressed = true;
        latest.current.onLongPress?.(point(e));
      }, 500);
    };
    map.on('mousedown', (e) => e.originalEvent.button === 0 && press(e));
    map.on('touchstart', (e) => (e.points.length === 1 ? press(e) : cancel()));
    for (const type of ['mouseup', 'touchend', 'touchcancel', 'movestart'] as const) map.on(type, cancel);
    map.on('contextmenu', (e) => !pressed && latest.current.onLongPress?.(point(e)));
    map.on('click', (e) => {
      if (!pressed) latest.current.onPress?.(point(e));
      pressed = false;
    });
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(container.current!);
    return () => {
      cancel();
      resize.disconnect();
      map.remove();
      setState(null);
    };
  }, []);

  useEffect(() => {
    if (!state || shownStyle.current === mapStyle) return;
    shownStyle.current = mapStyle;
    state.map.setStyle(mapStyle, { diff: false });
  }, [state, mapStyle]);

  return (
    <View style={style}>
      <div ref={container} data-testid="map" style={StyleSheet.flatten(StyleSheet.absoluteFill) as React.CSSProperties} />
      <MapContext.Provider value={state}>{state && children}</MapContext.Provider>
    </View>
  );
}

export function Camera({ ref }: { ref?: Ref<CameraRef>; initialViewState?: unknown }) {
  const map = useContext(MapContext)!.map;
  useImperativeHandle(ref, () => ({
    jumpTo: (o) => void map.easeTo({ ...o, duration: 0 }),
    fitBounds: ([w, s, e, n], o) => {
      const box = map.getContainer().getBoundingClientRect();
      // The sidebar may have opened or closed just now.
      map.resize();
      // The padding is made for a phone. In a small window it must not be larger than the map.
      const padding = box.height > 420 ? o.padding : 20;
      map.fitBounds([[w, s], [e, n]] as LngLatBoundsLike, { ...o, padding, maxZoom: w === e && s === n ? 14 : 16 });
    },
  }), [map]);
  return null;
}

const TICKS = Array.from({ length: 16 }, (_, i) => i * 22.5);

/** The buttons at the top right of the map: a north arrow like the one the native library draws, and `children` below it. */
export function Corner({ children }: { children: ReactNode }) {
  const { map, corner } = useContext(MapContext)!;
  const arrow = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const turn = () => {
      if (arrow.current) arrow.current.style.transform = `rotate(${-map.getBearing()}deg)`;
    };
    turn();
    map.on('rotate', turn);
    return () => void map.off('rotate', turn);
  }, [map]);
  return createPortal(
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="Turn the map north" onPress={() => map.resetNorthPitch({ duration: 300 })} style={styles.round}>
        <svg ref={arrow} viewBox="-20 -20 40 40" width="100%" height="100%" aria-hidden style={{ fill: colors.text, stroke: colors.text }}>
          {TICKS.map((angle) => <path key={angle} d="M0 -17V-13.5" strokeWidth={1.2} transform={`rotate(${angle})`} />)}
          <path d="M0 -11L4.5 -3H-4.5Z" style={{ fill: '#ff3b30', stroke: 'none' }} />
          <path d="M-3.2 7.5V-0.5L3.2 7.5V-0.5" strokeWidth={1.5} style={{ fill: 'none' }} />
        </svg>
      </Pressable>
      {children}
    </>,
    corner,
  );
}

type LayerProps = { id: string; type: string; /** Goes below this one, or below the names if it does not exist. */ beforeId?: string; maxzoom?: number; layout?: object; paint?: object };
export const Layer = (_: LayerProps) => null;

/** Where the names of the map begin. Styles of ours have a layer for that, in others they are the last symbols. */
function firstName(map: GlMap) {
  if (map.getLayer(NAMES)) return NAMES;
  const own = map.getStyle().layers.filter((l) => !('source' in l) || map.getSource(l.source as string)?.type === 'vector');
  return own[own.findLastIndex((l) => l.type !== 'symbol') + 1]?.id;
}

function useSource(id: string, source: object, children: ReactNode) {
  const { map, version } = useContext(MapContext)!;
  const first = useRef({ source, children });
  useEffect(() => {
    first.current = { source, children };
  });
  useEffect(() => {
    const layers = Children.toArray(first.current.children)
      .filter((c): c is ReactElement<LayerProps> => isValidElement(c))
      .map(({ props: { beforeId, ...layer } }) => ({ beforeId, layer: { ...layer, source: id } as LayerSpecification }));
    map.addSource(id, first.current.source as Parameters<GlMap['addSource']>[1]);
    // Without one, it goes on top.
    layers.forEach(({ layer, beforeId }) => map.addLayer(layer, beforeId && (map.getLayer(beforeId) ? beforeId : firstName(map))));
    return () => {
      // After a change of style, or when the map itself is gone, there is nothing left to remove.
      if (!map.style || !map.getSource(id)) return;
      layers.forEach(({ layer: l }) => map.getLayer(l.id) && map.removeLayer(l.id));
      map.removeSource(id);
    };
  }, [map, version, id]);
  // The look of a layer may change while it is shown.
  const looks = JSON.stringify(Children.toArray(children).filter((c) => isValidElement<LayerProps>(c)).map((c) => c.props));
  useEffect(() => {
    for (const { id: layer, layout = {}, paint = {} } of JSON.parse(looks) as LayerProps[]) {
      if (!map.getLayer(layer)) continue;
      Object.entries(layout).forEach(([name, value]) => map.setLayoutProperty(layer, name as 'visibility', value));
      Object.entries(paint).forEach(([name, value]) => map.setPaintProperty(layer, name as 'line-color', value));
    }
  }, [map, version, looks]);
  return { map, version };
}

export function GeoJSONSource({ id, data, children, ...options }: {
  id: string; data: GeoJSON.GeoJSON; maxzoom?: number; attribution?: string; children?: ReactNode;
}) {
  const { map, version } = useSource(id, { type: 'geojson', data, ...options }, children);
  useEffect(() => {
    const source = map.getSource(id) as { setData?: (d: GeoJSON.GeoJSON) => void } | undefined;
    source?.setData?.(data);
  }, [map, version, id, data]);
  return null;
}

/** Pictures for layers of the type "symbol", by name. */
export function Images({ images }: { images: Record<string, number> }) {
  const { map, version } = useContext(MapContext)!;
  useEffect(() => {
    let cancelled = false;
    for (const [name, image] of Object.entries(images)) {
      map.loadImage(String(image)).then(
        ({ data }) => !cancelled && !map.hasImage(name) && map.addImage(name, data),
        (e) => console.warn('No picture:', e),
      );
    }
    return () => {
      cancelled = true;
    };
  }, [map, version, images]);
  return null;
}

export function RasterSource({ id, children, ...source }: {
  id: string; tiles: string[]; tileSize?: number; maxzoom?: number; bounds?: [number, number, number, number];
  attribution?: string; children?: ReactNode;
}) {
  useSource(id, { type: 'raster', ...source }, children);
  return null;
}

/** `anchor`: the side of the marker that is at the spot. It is only read at first, like `offset`. */
export function Marker({ lngLat, anchor = 'center', offset = [0, 0], onPress, children }: {
  id?: string; lngLat: LngLat; anchor?: PositionAnchor; offset?: [x: number, y: number]; onPress?: () => void; children: ReactElement;
}) {
  const map = useContext(MapContext)!.map;
  const [element] = useState(() => document.createElement('div'));
  const marker = useRef<GlMarker | null>(null);
  const press = useRef(onPress);
  const [lng, lat] = lngLat;
  useEffect(() => {
    press.current = onPress;
  });
  useEffect(() => {
    const stop = (e: Event) => e.stopPropagation();
    const click = (e: Event) => {
      e.stopPropagation();
      press.current?.();
    };
    element.addEventListener('click', click);
    element.addEventListener('mousedown', stop);
    element.addEventListener('touchstart', stop, { passive: true });
    return () => {
      element.removeEventListener('click', click);
      element.removeEventListener('mousedown', stop);
      element.removeEventListener('touchstart', stop);
    };
  }, [element]);
  useEffect(() => {
    if (marker.current) marker.current.setLngLat([lng, lat]);
    else marker.current = new GlMarker({ element, anchor, offset }).setLngLat([lng, lat]).addTo(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, element, lng, lat]);
  useEffect(
    () => () => {
      marker.current?.remove();
      marker.current = null;
    },
    [map],
  );
  return createPortal(
    <div style={{ cursor: 'pointer', pointerEvents: onPress ? 'auto' : 'none' }}>{children}</div>,
    element,
  );
}
