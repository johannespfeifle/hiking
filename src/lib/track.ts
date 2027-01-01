import { distance, segments } from './geo';
import { climbs, smooth, TURN, withoutJumps, type Climbs } from './climb';
import { SPORTS } from './sports';
import type { Sport, TrackPoint } from './types';

const SPAN = 10 * 60_000; // ms
const NODE = 60_000;

/**
 * Puts together two kinds of heights. The barometer feels every step, but not how high above the sea it is, and the weather changes it slowly.
 * The others are some metres off each time, but right on average. So the barometer gives the changes, and the others where they belong.
 * Without a barometer, only the others are left.
 */
export function joinHeights(points: Pick<TrackPoint, 't' | 'baro'>[], others: (number | null)[]): (number | null)[] {
  const gaps = points.flatMap(({ t, baro }, i) => (baro == null || others[i] === null ? [] : [{ t, gap: others[i]! - baro }]));
  if (gaps.length < 5 || points.filter((p) => p.baro != null).length < points.length / 2) {
    const known = others.flatMap((h, i) => (h === null ? [] : [i]));
    const smoothed = smooth(known.map((i) => others[i]!), 2);
    const out: (number | null)[] = others.map(() => null);
    known.forEach((i, k) => (out[i] = smoothed[k]));
    return out;
  }
  // The middle one of the gaps around it, once a minute, so that a wrong one changes nothing.
  const nodes: { t: number; gap: number }[] = [];
  let [from, until] = [0, 0];
  for (let t = gaps[0].t; ; t += NODE) {
    while (until < gaps.length && gaps[until].t <= t + SPAN) until++;
    while (gaps[from].t < t - SPAN) from++;
    const near = gaps.slice(from, until).map((g) => g.gap).sort((a, b) => a - b);
    // During a long rest there are none.
    if (near.length) nodes.push({ t, gap: near[near.length >> 1] });
    if (t >= gaps[gaps.length - 1].t) break;
  }
  const even = smooth(nodes.map((n) => n.gap), 5);
  let next = 0;
  return points.map(({ t, baro }, i) => {
    if (baro == null) return others[i];
    while (next < nodes.length - 1 && nodes[next].t < t) next++;
    const [a, b] = [nodes[Math.max(0, next - 1)], nodes[next]];
    const share = b.t === a.t ? 1 : Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
    return baro + even[Math.max(0, next - 1)] * (1 - share) + even[next] * share;
  });
}

/**
 * The best heights for a recorded track, one for each point: those of the ground, or without them those of GPS, together with the barometer. Where
 * the points are does not change. GPS put 9 of 10 within 4 m of the trail on a real hike, and a smoother line would only cut the bends.
 */
export function bestHeights(points: TrackPoint[], ground?: number[]): (number | null)[] {
  let from = 0;
  return segments(points).flatMap((segment) => {
    const others = ground ? ground.slice(from, (from += segment.length)) : segment.map((p) => p.ele);
    return joinHeights(segment, others);
  });
}

export interface HikeStats {
  distance: number;
  ascent: number;
  descent: number;
  movingMs: number;
}

/**
 * The points are 5 m apart, so that no bend is cut off. But each is some metres beside the way, now left and now right. Added up over 5 m, that made a slow
 * walk up to 10 % too long in a trial with imitated GPS. Over 8 m, it was 1 % too short to 4 % too long.
 */
const STEP = 8;
/** The rougher the positions are, the longer are the steps. In a forest with 14 m, it was 10 to 14 % too long without this. */
const ROUGH_STEP = 1.5;

/** `final`: the heights were put together from all that is known, and are not just what GPS says. */
export function hikeStats(points: TrackPoint[], final = false, sport: Sport = 'hike'): HikeStats {
  const { slowest } = SPORTS[sport];
  const stats: HikeStats = { distance: 0, ascent: 0, descent: 0, movingMs: 0 };
  /** Steps with a stop in them, and the other ones. */
  const stops: [metres: number, ms: number][] = [];
  let walked = 0;
  // Pauses split a hike into segments. The gap between two segments is not walked distance.
  for (const segment of segments(points)) {
    let from = 0;
    for (let i = 1; i < segment.length; i++) {
      const d = distance(segment[from], segment[i]);
      if (d < Math.max(STEP, (segment[i].accuracy ?? 0) * ROUGH_STEP) && i < segment.length - 1) continue;
      const ms = segment[i].t - segment[from].t;
      from = i;
      stats.distance += d;
      if (ms <= 0) continue;
      if (d / (ms / 1000) < slowest) {
        stops.push([d, ms]);
        continue;
      }
      walked += d;
      stats.movingMs += ms;
    }
    const { up, down } = climbsOf(segment, final);
    stats.ascent += up.at(-1) ?? 0;
    stats.descent += down.at(-1) ?? 0;
  }
  // The metres of a step with a stop were walked as well, at about the usual speed. The rest of its time is the stop.
  if (walked > 0) {
    const perMetre = stats.movingMs / walked;
    for (const [d, ms] of stops) stats.movingMs += Math.min(ms, d * perMetre);
  }
  stats.movingMs = Math.round(stats.movingMs);
  return stats;
}

const LATELY = 30_000; // ms
/** How far the person came in the last half minute before `now`, to say how fast they are. Null if they stand still, or if nothing is known yet. */
export function lately(points: TrackPoint[], now: number): { distance: number; ms: number } | null {
  const last = points.at(-1);
  if (!last || now - last.t > LATELY) return null;
  let metres = 0;
  let i = points.length - 1;
  while (i > 0 && points[i - 1].segment === last.segment && last.t - points[i].t < LATELY) metres += distance(points[i - 1], points[i--]);
  const ms = last.t - points[i].t;
  // The step before may have a stop in it.
  return ms >= 5000 && ms <= 2 * LATELY ? { distance: metres, ms } : null;
}

const TOP = 10_000; // ms
/** The highest speed that someone kept up for 10 seconds, in m/s. For less, it would only be how much GPS is off. */
export function topSpeed(points: TrackPoint[]): number {
  let best = 0;
  for (const segment of segments(points)) {
    let from = 0;
    let metres = 0;
    for (let i = 1; i < segment.length; i++) {
      metres += distance(segment[i - 1], segment[i]);
      while (segment[i].t - segment[from + 1].t >= TOP) metres -= distance(segment[from], segment[++from]);
      const ms = segment[i].t - segment[from].t;
      if (ms >= TOP) best = Math.max(best, metres / (ms / 1000));
    }
  }
  return best;
}

const isHeight = (h: number | null | undefined): h is number => h != null;
/** The barometer is by far the best for this. GPS is only used without one. */
function climbsOf(segment: TrackPoint[], final: boolean): Climbs {
  const heights = segment.map((p) => p.ele).filter(isHeight);
  if (final) return climbs(heights, TURN.beside);
  const measured = segment.map((p) => p.baro).filter(isHeight);
  return measured.length > segment.length / 2 ? climbs(measured) : climbs(smooth(withoutJumps(heights), 3), TURN.gps);
}
