import { OfflineManager } from '@maplibre/maplibre-react-native';

// Map images that were already seen are kept, so that the mobile radio stays idle.
OfflineManager.setMaximumAmbientCacheSize(300 * 1024 * 1024).catch((e) => console.warn('Map memory:', e));

export {
  Camera, GeoJSONSource, Images, Layer, Map, Marker, RasterSource, type CameraRef, type LngLat,
} from '@maplibre/maplibre-react-native';
