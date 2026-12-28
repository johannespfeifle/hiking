import type { PowerEntry } from './batteryLog';
import { distance, type Fix } from './geo';

/** When a recording can do with less GPS. */

const LOW_BATTERY = 0.2;

/** A little more charge is needed to leave the saver again, so that it does not switch back and forth. */
export const needsSaver = (saving: boolean, level: number | null, lowPowerMode: boolean) =>
  lowPowerMode || (level !== null && level <= (saving ? LOW_BATTERY + 0.05 : LOW_BATTERY));

/** What a hike may take of the battery in an hour, whatever else the phone does meanwhile: half of it in 8 hours. */
export const GOAL = 0.5 / 8;

/**
 * True while the battery has fallen faster than that. It counts from the first moment at which the level changed, because the phone only
 * tells steps of 5 %, so the level at the start can be wrong by almost a step. Charging starts it anew.
 */
export function isTooFast(log: PowerEntry[], now: number): boolean {
  let from: { t: number; level: number } | null = null;
  let level: number | null = null;
  for (const e of log) {
    if (e.level === null) continue;
    if (e.charging || (level !== null && e.level > level)) from = null;
    else if (level !== null && e.level < level) from ??= { t: e.t, level: e.level };
    level = e.level;
  }
  return from !== null && level !== null && from.level - level > (GOAL * (now - from.t)) / 3600000;
}

/** No new point for this long means that the person rests. */
const REST_AFTER = 3 * 60_000;
/** Points come in batches, so a batch that does not come is the sign of a rest. */
export const quietTime = (batch: number) => batch + REST_AFTER;
/** A timer that is late says nothing, because the phone had stopped the app in the meantime. */
export const isOnTime = (due: number, now: number) => now - due < 15_000;

export interface Rest {
  since: number;
  at: Fix | null;
}

/** The rough position of a rest can be this wrong. */
const MIN_WALKED = 40; // m
/** Walking on is noticed at the latest after this distance, however rough the position is. */
const MAX_WALKED = 100;

/** Takes in the positions of a rest. True once the person walks on. */
export function walksOn(rest: Rest, fixes: Fix[]): boolean {
  for (const fix of fixes) {
    if (fix.accuracy === null || fix.accuracy < 0) continue;
    // The last points from before the rest are only handed over now.
    if (!rest.at || fix.t <= rest.since) {
      rest.at = fix;
      continue;
    }
    if (distance(rest.at, fix) > Math.min(MAX_WALKED, Math.max(MIN_WALKED, fix.accuracy))) return true;
  }
  return false;
}
