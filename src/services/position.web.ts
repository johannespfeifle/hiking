import { distance } from '../lib/geo';
import type { Position } from './position';

/** Like on the phone, a smaller change does not move the map. */
const STEP = 10; // metres

/** The browser asks by itself as soon as a position is needed. */
export async function askForPosition() {
  if (!('geolocation' in navigator)) throw new Error('This browser cannot tell your location.');
}

/**
 * Uses the browser directly. expo-location expects the browser to number its watches from 1, which those on iPhones
 * do not do, so it dropped every position there. It also does not report errors.
 */
export function watchPosition(onPosition: (at: Position) => void, onError: (e: Error) => void): () => void {
  let last: Position | undefined;
  const id = navigator.geolocation.watchPosition(
    ({ coords }) => {
      const at = { lat: coords.latitude, lng: coords.longitude };
      if (last && distance(last, at) < STEP) return;
      last = at;
      onPosition(at);
    },
    (e) => {
      if (e.code === e.PERMISSION_DENIED) {
        onError(new Error(
          'This page may not use your location. Allow it for this page and for your browser. ' +
          'On an iPhone: Settings > Privacy & Security > Location Services, then your browser. For Safari it is called "Safari Websites".',
        ));
      // Without a view of the sky, later positions may be missing for a while.
      } else if (!last) onError(new Error('Your location could not be found. Try again in a moment.'));
    },
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}
