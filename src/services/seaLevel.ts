import { Location } from 'expo-location/next';
import { Platform } from 'react-native';
import { knownHeight } from '../lib/geo';

/**
 * GPS measures heights from an ellipsoid that lies about 50 m below the sea in the Alps, and that is what the
 * recorded positions contain. The difference to the sea level changes by some metres over a long distance only.
 */
let known: { below: number; at: number } | null = null;
const FRESH = 15 * 60_000; // ms

async function difference(): Promise<number | null> {
  if (known && Date.now() - known.at < FRESH) return known.below;
  // Without waiting, this gives the last known position and does not turn GPS on.
  const position = await Location.getPosition({ timeout: 0 }).catch(() => null);
  // A position without GPS can say 0 for the sea level. That would put everything about 50 m off for a while.
  if (position && position.altitude !== null && position.mslAltitude !== 0) {
    // Older Android phones do not know the sea level.
    known = { below: position.mslAltitude === null ? 0 : position.altitude - position.mslAltitude, at: Date.now() };
  }
  return known?.below ?? null;
}

type Coords = { altitude: number | null; altitudeAccuracy: number | null };

/**
 * The measured heights as heights above the sea. Null where that is not known.
 * `single` stands for getCurrentPositionAsync, which already gives them on the iPhone, unlike a recording.
 */
export async function toSeaLevel(positions: Coords[], single = false): Promise<(number | null)[]> {
  const heights = positions.map((c) => knownHeight(c.altitude, c.altitudeAccuracy));
  if (single && Platform.OS === 'ios') return heights;
  const below = await difference();
  return heights.map((h) => (h === null || below === null ? null : h - below));
}
