import { Location } from 'expo-location/next';

/**
 * A phone measures heights from an ellipsoid that lies about 50 m below the sea in the Alps, and that is what the
 * recorded positions contain. The difference to the sea level changes by some metres over a long distance only.
 */
let known: { below: number; at: number } | null = null;
const FRESH = 15 * 60_000; // ms

async function difference(): Promise<number | null> {
  if (known && Date.now() - known.at < FRESH) return known.below;
  // Without waiting, this gives the last known position and does not turn GPS on.
  const position = await Location.getPosition({ timeout: 0 }).catch(() => null);
  if (position && position.altitude !== null) {
    // Older Android phones do not know the sea level.
    known = { below: position.mslAltitude === null ? 0 : position.altitude - position.mslAltitude, at: Date.now() };
  }
  return known?.below ?? null;
}

/** Turns measured heights into heights above the sea. Null if that is not possible. */
export async function toSeaLevel(altitudes: (number | null)[]): Promise<(number | null)[]> {
  const below = await difference();
  return altitudes.map((a) => (a === null || below === null ? null : a - below));
}
