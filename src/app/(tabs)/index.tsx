import { Platform } from 'react-native';
import { MapTab } from '../../components/MapScreen';

/** In the web version the map lies behind all pages, so this one is empty. See the root layout. */
export default function Index() {
  return Platform.OS === 'web' ? null : <MapTab />;
}
