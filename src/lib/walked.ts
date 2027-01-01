import { distance, pathLength, type Fix } from './geo';

/** In metres. Rough positions say little about the place, and so they count little in the line. But they also tell where someone goes, and how fast. */
const ROUGH = 50;
/** As exact as GPS soon gets after it was turned on. */
const EXACT = 10;
/** Whoever took fewer steps since the start still stands there, and only put the phone away. */
const FIRST_STEPS = 5;
/** Nobody waits longer than this for the first point, for example under a roof. */
const WAITS = 180_000;

/** Negative on the iPhone if it does not know. */
const speedOf = ({ speed }: Fix) => (speed != null && speed >= 0 ? speed : null);
/** GPS measures at every full second, within 2 ms on a real hike, and only GPS knows the speed. Positions with neither are from Wi-Fi and can be 50 m off, whatever they say. */
const isSigned = (fix: Fix) => speedOf(fix) !== null || Math.abs(fix.t - Math.round(fix.t / 1000) * 1000) <= 2;
/** So many with a sign in a row are no chance. If there were that many without, the phone never shows one, and every position counts. */
const SIGNS = 3;
const NO_SIGNS = 20;

/** In m/s. Whoever is faster for so many positions moves, also without steps: on a bike, in a cable car, or if the phone does not feel them. */
const MOVES = 0.6;
const TIMES = 4;
/** Under a roof, GPS also measures a speed for someone who sits. So it has to be so many times higher than it is inexact. */
const SURE_SPEED = 1.6;
/** Fewer steps in half a minute are no walk, even up a steep slope. */
const STEPS = 20;
const STEPS_TIME = 30_000;
/** Except if GPS is sure of each speed, however low it is. Then half of them are enough. Otherwise, someone slow who passes the same place again, for example on hairpins, seems to have sat there. */
const FEW_STEPS = 10;
/** Whoever is suddenly so much slower than just before, and slower than any walk, has stopped. GPS knows that at once, the step counter only half a minute later. */
const STOPPED = 1 / 3;
const CREEPS = 0.8; // m/s
/** Whoever goes on after a stop already did so for up to this long before it was sure. */
const START = 30_000;
/** Positions further away than this and some times their inaccuracy are somewhere else. */
const GONE = 15; // m
/** After a rest of this length, the way only goes on there. Otherwise, a hut where GPS moves around would make a scribble. */
const REST = 60_000;
/** Someone who seems to stand still is gone after all when positions are there for so long. */
const SURE = 30_000;

const MAX_SPEED = 60; // m/s, for phones that do not say how fast they are
/** Whoever is faster than `fastest`, for example in a bus, is about as fast as the phone itself says. */
function isPossible(from: Fix, to: Fix, fastest: number): boolean {
  const limit = to.speed == null ? MAX_SPEED : Math.max(fastest, 2 * to.speed);
  return distance(from, to) / ((to.t - from.t) / 1000) <= limit;
}

/** With points close together, bends and hairpins get exact. But if GPS is not, most of what is between them is a mistake. So with an accuracy from 5 m on, they get further apart, up to so many times. */
const ROUGHER = 5 / 3;
const apart = (step: number, { accuracy }: Fix) => step * Math.min(ROUGHER, Math.max(1, accuracy! / 5));

export interface Way {
  /** So far apart are the points, in metres, if GPS is exact. Otherwise a bit further, see `ROUGHER`. */
  step: number;
  /** In m/s. Faster only counts if the phone itself says so. */
  fastest: number;
  /** How many steps the person took between two times, or null if the phone cannot tell. */
  steps?: (from: number, to: number) => Promise<number | null>;
}

/**
 * Finds the positions that belong to the way a person walked. It changes none of them: that is done afterwards, see clean.ts. Two things put lines
 * into a track that nobody walked. Positions that are wrong: they are very rough, not from GPS, or jump. And positions of someone who stands still,
 * which move around as well, above all under a roof. `start`: when the recording began or went on.
 */
export function findWay(start: number) {
  /** The last point of the track. */
  let last: Fix | null = null;
  /** Before the track has one: everything since the start. */
  let early: Fix[] = [];
  let latest = start;
  let signs = 0;
  let noSigns = 0;
  let recent: Fix[] = [];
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
    recent = [...recent.slice(1 - TIMES), fix];
    return fix.accuracy <= ROUGH;
  }

  const isFast = (fix: Fix) => (speedOf(fix) ?? 0) >= Math.max(MOVES, SURE_SPEED * (fix.speedAccuracy ?? 0));
  const isSure = (fix: Fix) => (speedOf(fix) ?? 0) >= SURE_SPEED * Math.max(0.1, fix.speedAccuracy ?? Infinity);
  const moves = async (fix: Fix, steps: Way['steps']) =>
    recent.every(isFast) || ((await steps?.(fix.t - STEPS_TIME, fix.t)) ?? 0) >= (recent.every(isSure) ? FEW_STEPS : STEPS);
  /**
   * GPS is rough when it was just turned on, and gets more exact from second to second. So for whoever still stands at the start, the track begins
   * when it is exact, or when they leave, with the most exact position until then. From the very first one, a hook would lead to the real start.
   * Returns where the track begins, and what came after the person left, so nothing of the way gets lost.
   */
  async function begin(fix: Fix, steps: Way['steps']): Promise<Fix[]> {
    // Without a step counter, nobody knows if they still stand there.
    const walked = async (to: Fix) => ((await steps?.(start, to.t)) ?? FIRST_STEPS) >= FIRST_STEPS;
    early.push(fix);
    const walks = await walked(fix);
    const rides = recent.length === TIMES && recent.every(isFast);
    if (!walks && !rides && (fix.accuracy! > EXACT || isFast(fix)) && fix.t - start < WAITS) return [];
    // How many are from before they left. The step counter is late: it knows that only now, or if it still says nothing, they may have left half a minute ago.
    let stood = early.length;
    while (stood > 1 && (walks ? await walked(early[stood - 1]) : rides && fix.t - early[stood - 1].t < STEPS_TIME)) stood--;
    const first = early.slice(0, stood).reduce((best, f) => (f.accuracy! <= best.accuracy! ? f : best));
    const left = walks ? stood : Math.max(stood, early.length - TIMES);
    // They still stood there just before they left. With its own time, it would look like they had walked ever since, and the line would begin behind them.
    const { t } = early[left - 1];
    return [t === first.t ? first : { ...first, t }, ...early.slice(left).filter((f) => f !== fix)];
  }
  const isFurther = (from: Fix, to: Fix, step: number) => distance(from, to) >= step * 0.9;
  const isGone = (from: Fix, to: Fix, times: number) => distance(from, to) > GONE + times * to.accuracy!;
  /** Those of them that are so far apart. */
  function thin(from: Fix, fixes: Fix[], far: (fix: Fix) => number): Fix[] {
    const points = [from];
    for (const fix of fixes) if (isFurther(points.at(-1)!, fix, far(fix))) points.push(fix);
    return points;
  }
  /** How long the way through them is. Small steps would make it too long for everybody, because all positions move around a little. */
  const lengthOf = (from: Fix, fixes: Fix[], step: number) => pathLength(thin(from, fixes, (f) => Math.max(step, f.accuracy!)));

  /** Nothing gets lost if both the speed and the step counter are wrong, it only comes later. */
  function hold(from: Fix, fix: Fix, { step, fastest }: Way): Fix[] {
    const metres = distance(from, fix);
    if (metres <= step + fix.accuracy! / 2) held = [];
    held.push(fix);
    if (!isGone(from, fix, 3)) gone = null;
    else gone ??= fix.t;
    if (gone === null || fix.t - gone < SURE) return [];
    // Positions that only move around take a much longer way than a slow person could.
    return lengthOf(from, held, step) / ((fix.t - held[0].t) / 1000) < fastest / 2 ? thin(from, held, () => step).slice(1) : [];
  }

  async function next(last: Fix, fix: Fix, way: Way): Promise<Fix[]> {
    const { fastest, steps } = way;
    const step = apart(way.step, fix);
    const isResting = fix.t - last.t > REST && !isGone(last, fix, 2);
    const before = fix.t - last.t < STEPS_TIME ? [last, ...recent] : recent;
    const slow = Math.min(CREEPS, STOPPED * Math.max(...before.map((f) => speedOf(f) ?? 0)));
    const stands = (f: Fix) => (speedOf(f) ?? slow) < slow;
    if (isResting || stands(fix) || !(await moves(fix, steps))) return hold(last, fix, { ...way, step });
    if (!isFurther(last, fix, step)) return [];
    const isThere = isPossible(last, fix, fastest) || (doubt !== null && isPossible(doubt, fix, fastest));
    doubt = isThere ? null : fix;
    if (!isThere) return [];
    // Whoever went on from the last point did all of it, only slowly or with a weak signal. After a rest, only the last part is the way on.
    const wentOn = lengthOf(last, [...held, fix], step) < 2 * distance(last, fix);
    return [...thin(last, held.filter((f) => !stands(f) && (wentOn || fix.t - f.t <= START)), () => step).slice(1), fix];
  }

  /** Takes in what GPS measured, and returns the new points of the track. */
  return async (fixes: Fix[], way: Way): Promise<Fix[]> => {
    const points: Fix[] = [];
    function add(news: Fix[]) {
      if (news.length === 0) return;
      points.push(...news);
      last = news.at(-1)!;
      [held, gone] = [[], null];
    }
    for (const fix of [...fixes].sort((a, b) => a.t - b.t)) {
      if (!isGood(fix)) continue;
      if (!last) {
        const [first, ...later] = await begin(fix, way.steps);
        if (!first) continue;
        add([first]);
        held = later;
      }
      if (last!.t < fix.t) add(await next(last!, fix, way));
    }
    return points;
  };
}
