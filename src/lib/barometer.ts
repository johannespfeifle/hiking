export interface Reading {
  t: number;
  height: number;
}

/** The height at which the standard atmosphere has this pressure, in kPa. The weather moves it by up to 100 m, but only slowly. */
export const heightOf = (pressure: number) => 44330.77 * (1 - (pressure / 101.325) ** 0.190263);

/** Without a reading so close, the barometer was not running. */
const NEAR = 30_000; // ms

/** The height at a time between two readings, or null. The readings are in the order of their time. */
export function readingAt(readings: Reading[], t: number): number | null {
  let [lo, hi] = [0, readings.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (readings[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  const [before, after] = [readings[lo - 1], readings[lo]];
  const isNear = (r?: Reading) => !!r && Math.abs(r.t - t) <= NEAR;
  if (isNear(before) && isNear(after)) return before.height + ((after.height - before.height) * (t - before.t)) / (after.t - before.t);
  return isNear(before) ? before.height : isNear(after) ? after.height : null;
}
