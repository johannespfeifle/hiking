import { SPORTS, timeFor } from './sports';
import type { LngLat, Pt, TrackPoint } from './types';

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function distance(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function pathLength(points: { lat: number; lng: number }[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += distance(points[i - 1], points[i]);
  return sum;
}

const FINGER = 22; // screen points

/** The position in `points` of what a finger at this spot of the map means, or -1. Null entries are skipped. */
export function nearest(points: ({ lat: number; lng: number } | null)[], [lng, lat]: LngLat, zoom: number): number {
  const metresPerPoint = (78271.517 * Math.cos(rad(lat))) / 2 ** zoom;
  let best = -1;
  let bestDistance = FINGER * metresPerPoint;
  points.forEach((p, i) => {
    const d = p ? distance(p, { lng, lat }) : Infinity;
    if (d <= bestDistance) {
      best = i;
      bestDistance = d;
    }
  });
  return best;
}

type Spot = { lat: number; lng: number };
/** Metres east and north of `from`. Good enough for what fits on a screen. */
const flat = (from: Spot) => {
  const east = 111195 * Math.cos(rad(from.lat));
  return (p: Spot): [number, number] => [(p.lng - from.lng) * east, (p.lat - from.lat) * 111195];
};
/** From a point to the nearest spot of a straight leg. */
function toLeg([x, y]: [number, number], [ax, ay]: [number, number], [bx, by]: [number, number]): number {
  const [dx, dy] = [bx - ax, by - ay];
  const long = dx * dx + dy * dy;
  const t = long === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** The position in `lines` of the one a finger at this spot of the map means, or -1. */
export function nearestLine(lines: Spot[][][], [lng, lat]: LngLat, zoom: number): number {
  const at = flat({ lat, lng });
  let best = -1;
  let bestDistance = (FINGER * 78271.517 * Math.cos(rad(lat))) / 2 ** zoom;
  lines.forEach((parts, i) => {
    for (const part of parts) {
      for (let k = 1; k < part.length; k++) {
        const d = toLeg([0, 0], at(part[k - 1]), at(part[k]));
        if (d < bestDistance) [best, bestDistance] = [i, d];
      }
    }
  });
  return best;
}

/** Leaves out points until the line would be off by more than so many metres. */
export function simplify(points: Spot[], tolerance: number): Spot[] {
  if (points.length < 3) return points;
  const xy = points.map(flat(points[0]));
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const legs: [number, number][] = [[0, points.length - 1]];
  while (legs.length > 0) {
    const [a, b] = legs.pop()!;
    let far = a;
    let most = tolerance;
    for (let i = a + 1; i < b; i++) {
      const d = toLeg(xy[i], xy[a], xy[b]);
      if (d > most) [far, most] = [i, d];
    }
    if (far === a) continue;
    keep[far] = 1;
    legs.push([a, far], [far, b]);
  }
  return points.filter((_, i) => keep[i]).map(({ lat, lng }) => ({ lat, lng }));
}

/** About 10 cm. Longer numbers only make a route larger. */
const short = (degrees: number) => Math.round(degrees * 1e6) / 1e6;

/** Splits long legs so that heights can be read along the line, not only at its corners. Every 10 m for a day of up to 20 km. */
export function densify(pts: Pt[], maxSamples = 2000, minStep = 10): Pt[] {
  const step = Math.max(minStep, pathLength(pts) / maxSamples);
  const out = pts.slice(0, 1);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.max(1, Math.ceil(distance(a, b) / step));
    for (let k = 1; k < n; k++) {
      out.push({
        lat: short(a.lat + ((b.lat - a.lat) * k) / n),
        lng: short(a.lng + ((b.lng - a.lng) * k) / n),
        ele: null,
        ...(b.way && { way: b.way }),
      });
    }
    out.push(b);
  }
  return out;
}

export function segments(points: TrackPoint[]): TrackPoint[][] {
  const out: TrackPoint[][] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && last[0].segment === p.segment) last.push(p);
    else out.push([p]);
  }
  return out;
}

/** So many points of a track are drawn as its end, at most twice as many. */
const END = 50;
/** The part of a track that stays the same for a while, and its end, which starts with the last point of that part. */
export function splitTrack<T>(points: T[]): { done: T[]; end: T[] } {
  const until = Math.max(0, Math.floor(points.length / END) - 1) * END;
  return { done: points.slice(0, until), end: points.slice(Math.max(0, until - 1)) };
}

export interface Fix {
  lat: number;
  lng: number;
  ele: number | null;
  accuracy: number | null;
  /** Metres per second, as the phone measures it. Negative on the iPhone if it does not know. */
  speed?: number | null;
  t: number;
  /** Height by the barometer. Only its changes are right. */
  baro?: number | null;
}

/** Heights that can be further off than this only add climbs that were never walked. */
const MAX_HEIGHT_ERROR = 15; // m

/** A phone without a height for a position reports 0 m, with an accuracy of 0 or less. */
export function knownHeight(altitude?: number | null, accuracy?: number | null): number | null {
  if (altitude == null) return null;
  // Before version 8, Android gives no accuracy at all.
  return (accuracy == null ? altitude !== 0 : accuracy > 0 && accuracy <= MAX_HEIGHT_ERROR) ? altitude : null;
}

export const MAX_ACCURACY = 35; // m
/** Positions from GPS mostly are this exact, those from Wi-Fi mostly are not. */
export const isExact = ({ accuracy }: Pick<Fix, 'accuracy'>) => accuracy !== null && accuracy >= 0 && accuracy <= 20;
/** Without an exact one for so long, for example in a gorge, a rougher one is better than none. */
const NO_EXACT = 10_000;
/** Negative on the iPhone if it does not know. */
const hasSpeed = ({ speed }: Fix) => speed != null && speed >= 0;
/** GPS measures at every full second, within 2 ms on a real hike. Wi-Fi is found at any time. */
const isOnSecond = ({ t }: Fix) => Math.abs(t - Math.round(t / 1000) * 1000) <= 2;
/** Some phones never say so. */
export const isFromGps = (fix: Fix) => hasSpeed(fix) || isOnSecond(fix);
const MAX_SPEED = 60; // m/s, for phones that do not say how fast they are

/** Whoever is faster than `fastest`, for example in a bus, is about as fast as the phone itself says. */
function isPossible(from: Spot & { t: number }, to: Fix, fastest: number): boolean {
  const limit = to.speed == null ? MAX_SPEED : Math.max(fastest, 2 * to.speed);
  return distance(from, to) / ((to.t - from.t) / 1000) <= limit;
}

/**
 * Decides for one raw position after the other whether it is good enough to store. Only GPS knows the speed of the person, and it measures
 * at full seconds. A position with neither is from Wi-Fi and can be 50 m off, whatever it says, above all while the person stands still and nothing else comes.
 */
export function trackFilter() {
  /** One that jumped away. If the next one agrees with it, the person really is there, for example after a ride without signal. */
  let doubt: Fix | null = null;
  /** Some phones never say it. */
  let knowsSpeed = false;
  return (fix: Fix, segmentStartedAt: number, previous: (Spot & { t: number }) | null, fastest = SPORTS.hike.fastest): boolean => {
    if (fix.accuracy === null || fix.accuracy < 0 || fix.accuracy > MAX_ACCURACY) return false;
    // iOS first delivers a cached position from before the start.
    if (fix.t < segmentStartedAt || (previous && fix.t <= previous.t)) return false;
    knowsSpeed ||= hasSpeed(fix);
    const isLate = fix.t - (previous?.t ?? segmentStartedAt) >= NO_EXACT;
    if (!previous) return isExact(fix) || isLate;
    const isGps = isFromGps(fix) || !knowsSpeed;
    if (!(isExact(fix) && isGps) && !isLate) return false;
    const agrees = doubt !== null && fix.t > doubt.t && isPossible(doubt, fix, fastest);
    const good = agrees || (isGps && isPossible(previous, fix, fastest));
    doubt = good ? null : fix;
    // Steps shorter than the error are no walking, but a zigzag.
    return good && distance(previous, fix) >= fix.accuracy * 0.9;
  };
}

/** Leaves out what is not this far from the one before. While the app is closed, iOS does that itself, but measures a little differently. */
export function apart<T extends Spot>(spots: T[], from: Spot | null, metres: number): T[] {
  let last = from;
  return spots.filter((s) => {
    if (last && distance(last, s) < metres * 0.9) return false;
    last = s;
    return true;
  });
}

/**
 * The phone may answer with a position from a moment before the start. The person still stands there, so it counts as the
 * first point. Otherwise that would only come after some metres of walking.
 */
export const startTime = (t: number, startedAt: number) => (t < startedAt && startedAt - t <= 10_000 ? startedAt : t);

/**
 * Walking time without breaks, like on the yellow signs in Switzerland: 13 minutes for a kilometre, 10 for 100 m up and 3 for 100 m down.
 * The signs count each slope on its own, see hikingTime in https://github.com/geoadmin/web-mapviewer. This comes close to it: on 17 stages of
 * SwitzerlandMobility it is 4 % too short to 5 % too long. DIN 33466 (4 km/h, 300 m/h up, 500 m/h down) was 17 to 43 % too long there.
 */
export function walkingTimeMs(dist: number, ascent: number | null, descent: number | null): number {
  return timeFor('hike', dist, ascent, descent);
}

export function bounds(points: { lat: number; lng: number }[]): [number, number, number, number] | null {
  if (points.length === 0) return null;
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) {
    w = Math.min(w, p.lng);
    e = Math.max(e, p.lng);
    s = Math.min(s, p.lat);
    n = Math.max(n, p.lat);
  }
  return [w, s, e, n];
}

/** Roughly, as a box around the country. */
export const inSwitzerland = (p: { lat: number; lng: number }) =>
  p.lat > 45.8 && p.lat < 47.82 && p.lng > 5.94 && p.lng < 10.5;
