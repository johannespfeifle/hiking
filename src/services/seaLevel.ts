import { Location } from 'expo-location/next';

/**
 * Android measures heights from an ellipsoid that lies about 50 m below the sea in the Alps. The difference to the sea level changes by some
 * metres over a long distance only. The iPhone gives the height above the sea itself.
 */
let known: { below: number; at: number } | null = null;
const FRESH = 15 * 60_000; // ms

/** How much to take off a height to get the one above the sea, or null if that is not known yet. */
export async function belowSea(): Promise<number | null> {
  if (known && Date.now() - known.at < FRESH) return known.below;
  // Without waiting, this gives the last known position and does not turn GPS on.
  const position = await Location.getPosition({ timeout: 0 }).catch(() => null);
  // A position without GPS can say 0 for the sea level. That would put everything about 50 m off for a while.
  if (position && position.altitude !== null && position.mslAltitude !== 0) {
    // Older phones do not know the sea level.
    known = { below: position.mslAltitude === null ? 0 : position.altitude - position.mslAltitude, at: Date.now() };
  }
  return known?.below ?? null;
}
