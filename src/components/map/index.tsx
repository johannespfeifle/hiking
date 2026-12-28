import {
  GeoJSONSource as NativeGeoJSONSource, LogManager, Map as NativeMap, Marker as NativeMarker, OfflineManager, RasterSource as NativeRasterSource,
  type GeoJSONSourceProps, type MapProps, type MarkerProps, type RasterSourceProps,
} from '@maplibre/maplibre-react-native';
import { File, Paths } from 'expo-file-system';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

// Map images that were already seen are kept, so that the mobile radio stays idle.
OfflineManager.setMaximumAmbientCacheSize(300 * 1024 * 1024).catch((e) => console.warn('Map memory:', e));

// Without signal many images are missing. That is no error of the app, but would be shown as one during development.
LogManager.onLog(({ message }) => {
  if (!message.includes('Failed to load tile')) return false;
  if (__DEV__) console.log(message);
  return true;
});

export { Camera, Images, Layer, type CameraRef, type LngLat } from '@maplibre/maplibre-react-native';

// `scripts/try-ios.sh` creates this file before it taps. Then every tap that arrives is written to it.
const tapFile = new File(Paths.document, 'taps.txt');
const taps: string[] | null = tapFile.exists ? [] : null;
const note = (what: string) => {
  if (!taps) return;
  taps.push(`${new Date().toISOString().slice(11, 23)} ${what}`);
  tapFile.write(taps.join('\n') + '\n');
};

/**
 * The library sends all lines and the style to the map as text, and writes that text anew whenever anything on the screen changes, such as at
 * every GPS point. Here it is written once for each object.
 */
const written = new WeakMap<object, string>();
function asText<T extends object>(value: T | string): string {
  if (typeof value === 'string') return value;
  const text = written.get(value) ?? JSON.stringify(value);
  written.set(value, text);
  return text;
}
export const GeoJSONSource = ({ data, ...props }: GeoJSONSourceProps) => <NativeGeoJSONSource {...props} data={asText(data)} />;
export const Map = ({ mapStyle, onPress, ...props }: MapProps & { mapStyle: NonNullable<MapProps['mapStyle']> }) => (
  <NativeMap
    {...props}
    mapStyle={asText(mapStyle)}
    onPress={(e) => {
      note(`map ${e.nativeEvent.point.map(Math.round).join(',')}`);
      onPress?.(e);
    }}
  />
);

/**
 * A symbol that can be tapped. The library passes every tap on it on to the map, where it would count a second time. On the iPhone, it also
 * - only selects the symbol when the tap is up to 5 points beside it, without calling that a tap, and
 * - keeps it selected. The next taps then take other ways, and once the symbol goes away, the map would be tapped where the finger was last.
 */
export function Marker({ onPress, ...marker }: Omit<MarkerProps, 'onPress' | 'selected' | 'ref'> & { onPress?: () => void }) {
  const pressed = useRef(false);
  const [selected, setSelected] = useState(false);
  useEffect(() => {
    if (!selected) return;
    // Longer than the map waits for the second tap of a double tap.
    const timer = setTimeout(() => setSelected(false), 500);
    return () => clearTimeout(timer);
  }, [selected]);
  const ios = Platform.OS === 'ios' && {
    selected,
    onSelect: () => {
      note(`${marker.id} selected${selected ? ' again' : ''}${pressed.current ? ' by its press' : ''}`);
      if (selected) return;
      setSelected(true);
      if (!pressed.current) onPress?.();
      pressed.current = false;
    },
    onDeselect: () => {
      note(`${marker.id} deselected`);
      pressed.current = false;
    },
  };
  return (
    <NativeMarker
      {...marker}
      {...ios}
      onPress={(e) => {
        note(`${marker.id} pressed`);
        if (!onPress) return;
        e.stopPropagation();
        pressed.current = true;
        onPress();
      }}
    />
  );
}

/** Only the browser version puts buttons on the map this way. Here the library draws the north arrow. */
export const Corner = (_: { children: ReactNode }) => null;

/**
 * Requests nothing outside of `bounds`: west, south, east, north. The library has no such option, and
 * the servers answer each of those requests with an error. A description of the source in a file can have it.
 */
export function RasterSource({ bounds, children, ...source }: RasterSourceProps & { id: string; bounds?: [number, number, number, number] }) {
  const { id, tiles, maxzoom, attribution, tileSize } = source;
  const [url] = useState(() => {
    if (!bounds) return null;
    try {
      const file = new File(Paths.cache, `source-${id}.json`);
      file.write(JSON.stringify({ tilejson: '2.2.0', tiles, maxzoom, attribution, bounds }));
      return file.uri;
    } catch (e) {
      console.warn('Map source:', e);
      return null;
    }
  });
  return <NativeRasterSource {...(url ? { id, url, tileSize } : source)}>{children}</NativeRasterSource>;
}
