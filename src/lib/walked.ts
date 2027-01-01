import { distance, pathLength, type Fix } from './geo';

/** As exact as GPS says it is under an open sky, in metres. */
const EXACT = 10;
/** How exact a position has to be. In a forest or a gorge, a rougher one is better than none, but only if nothing better came for a while. */
const needed = (waited: number) => EXACT * (waited < 10_000 ? 1 : waited < 30_000 ? 2 : 3.5);

/** Negative on the iPhone if it does not know. */
const speedOf = ({ speed }: Fix) => (speed != null && speed >= 0 ? speed : null);
/** GPS measures at every full second, within 2 ms on a real hike, and only GPS knows the speed. Positions with neither are from Wi-Fi and can be 50 m off, whatever they say. */
const isSigned = (fix: Fix) => speedOf(fix) !== null || Math.abs(fix.t - Math.round(fix.t / 1000) * 1000) <= 2;
/** So many with a sign in a row are no chance. If there were that many without, the phone never shows one, and every position counts. */
const SIGNS = 3;
const NO_SIGNS = 20;

/** In m/s. Whoever is faster for so many positions moves, also without steps: on a bike, in a cable car, or if the phone does not feel them. */
const MOVES = 0.6;
const TIMES = 3;
/** Fewer steps in half a minute are no walk, even up a steep slope. */
const STEPS = 20;
const STEPS_TIME = 30_000;
/** Someone who seems to stand still is gone after all when positions are further away than this and some times their inaccuracy, for so long. */
const GONE = 15; // m
const SURE = 30_000;

const MAX_SPEED = 60; // m/s, for phones that do not say how fast they are
/** Whoever is faster than `fastest`, for example in a bus, is about as fast as the phone itself says. */
function isPossible(from: Fix, to: Fix, fastest: number): boolean {
  const limit = to.speed == null ? MAX_SPEED : Math.max(fastest, 2 * to.speed);
  return distance(from, to) / ((to.t - from.t) / 1000) <= limit;
}

export interface Way {
  /** So far apart are the points, in metres. */
  step: number;
  /** In m/s. Faster only counts if the phone itself says so. */
  fastest: number;
  /** How many steps the person took between two times, or null if the phone cannot tell. */
  steps?: (from: number, to: number) => Promise<number | null>;
}

/**
 * Finds the way that the person walked in what GPS measures. It changes no position: each one either counts as it is, or not at all. Two things put
 * lines into a track that nobody walked. Positions that are wrong: they are rough, not from GPS, or jump. And positions of someone who stands still,
 * which move around as well, above all under a roof. `start`: when the recording began or went on.
 */
export function findWay(start: number) {
  /** The last point of the track. */
  let last: Fix | null = null;
  let latest = start;
  let exactAt = start;
  let signs = 0;
  let noSigns = 0;
  let speeds: number[] = [];
  /** One that jumped away. If the next one agrees with it, the person really is there, for example after a ride without signal. */
  let doubt: Fix | null = null;
  /** While the person seems to stand still: what came after the last position next to it, and since when they seem to be gone. */
  let held: Fix[] = [];
  let gone: number | null = null;

  function isGood(fix: Fix) {
    if (fix.accuracy === null || fix.accuracy < 0 || fix.t <= latest) return false;
    latest = fix.t;
    if (isSigned(fix)) signs++;
    else if (signs < SIGNS) [signs, noSigns] = [0, noSigns + 1];
    if (!isSigned(fix) && (signs >= SIGNS || noSigns < NO_SIGNS)) return false;
    speeds = [...speeds.slice(1 - TIMES), speedOf(fix) ?? 0];
    if (fix.accuracy > needed(fix.t - exactAt)) return false;
    if (fix.accuracy <= EXACT) exactAt = fix.t;
    return true;
  }

  const moves = async (fix: Fix, steps: Way['steps']) => Math.min(...speeds) >= MOVES || ((await steps?.(fix.t - STEPS_TIME, fix.t)) ?? 0) >= STEPS;
  const isFurther = (from: Fix, to: Fix, step: number) => distance(from, to) >= Math.max(step, to.accuracy!) * 0.9;

  /** Nothing gets lost if both the speed and the step counter are wrong, it only comes later. */
  function hold(from: Fix, fix: Fix, { step, fastest }: Way): Fix[] {
    const metres = distance(from, fix);
    if (metres <= step + fix.accuracy! / 2) held = [];
    held.push(fix);
    if (metres <= GONE + 3 * fix.accuracy!) gone = null;
    else gone ??= fix.t;
    if (gone === null || fix.t - gone < SURE) return [];
    const points = [from];
    for (const f of held) if (isFurther(points.at(-1)!, f, step)) points.push(f);
    // Positions that only move around take a much longer way than a slow person could.
    return pathLength(points) / ((fix.t - held[0].t) / 1000) < fastest / 2 ? points.slice(1) : [];
  }

  async function next(fix: Fix, way: Way): Promise<Fix[]> {
    const { step, fastest, steps } = way;
    if (!isGood(fix)) return [];
    if (!last) return [fix];
    if (!(await moves(fix, steps))) return hold(last, fix, way);
    if (!isFurther(last, fix, step)) return [];
    const isThere = isPossible(last, fix, fastest) || (doubt !== null && isPossible(doubt, fix, fastest));
    doubt = isThere ? null : fix;
    return isThere ? [fix] : [];
  }

  /** Takes in what GPS measured, and returns the new points of the track. */
  return async (fixes: Fix[], way: Way): Promise<Fix[]> => {
    const points: Fix[] = [];
    for (const fix of [...fixes].sort((a, b) => a.t - b.t)) {
      const news = await next(fix, way);
      if (news.length === 0) continue;
      points.push(...news);
      last = news.at(-1)!;
      [held, gone] = [[], null];
    }
    return points;
  };
}
