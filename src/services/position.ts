import * as Location from 'expo-location';

export type Position = { lat: number; lng: number };

export async function askForPosition() {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) throw new Error('Allow location access for this app in the settings of your phone.');
}

/** Reports every new position until the returned function is called. */
export function watchPosition(onPosition: (at: Position) => void, onError: (e: Error) => void): () => void {
  let stopped = false;
  let subscription: Location.LocationSubscription | undefined;
  Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 10 }, ({ coords }) =>
    onPosition({ lat: coords.latitude, lng: coords.longitude }),
  )
    .then((s) => {
      if (stopped) s.remove();
      else subscription = s;
    })
    .catch((e) => !stopped && onError(e));
  return () => {
    stopped = true;
    subscription?.remove();
  };
}
