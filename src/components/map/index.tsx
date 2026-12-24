import { LogManager, OfflineManager, RasterSource as NativeRasterSource, type RasterSourceProps } from '@maplibre/maplibre-react-native';
import { File, Paths } from 'expo-file-system';
import { useState, type ReactNode } from 'react';

// Map images that were already seen are kept, so that the mobile radio stays idle.
OfflineManager.setMaximumAmbientCacheSize(300 * 1024 * 1024).catch((e) => console.warn('Map memory:', e));

// Without signal many images are missing. That is no error of the app, but would be shown as one during development.
LogManager.onLog(({ message }) => {
  if (!message.includes('Failed to load tile')) return false;
  if (__DEV__) console.log(message);
  return true;
});

export { Camera, GeoJSONSource, Images, Layer, Map, Marker, type CameraRef, type LngLat } from '@maplibre/maplibre-react-native';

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
