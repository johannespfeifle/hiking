import { knownHeight } from '../lib/geo';

/** Browsers do not tell more than the measured height. */
export const toSeaLevel = async (positions: { altitude: number | null; altitudeAccuracy: number | null }[]) =>
  positions.map((c) => knownHeight(c.altitude, c.altitudeAccuracy));
