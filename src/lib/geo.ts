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

/** Splits long legs so that heights can be read along the line, not only at its corners. */
export function densify(pts: Pt[], maxSamples = 500, minStep = 30): Pt[] {
  const step = Math.max(minStep, pathLength(pts) / maxSamples);
  const out = pts.slice(0, 1);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.max(1, Math.ceil(distance(a, b) / step));
    for (let k = 1; k <= n; k++) {
      out.push({
        lat: a.lat + ((b.lat - a.lat) * k) / n,
        lng: a.lng + ((b.lng - a.lng) * k) / n,
        ele: null,
        ...(b.way && { way: b.way }),
      });
    }
  }
  return out;
}

function smooth(values: number[], radius: number): number[] {
  return values.map((_, i) => {
    // The window shrinks evenly near the ends, so start and end heights stay exact.
    const r = Math.min(radius, i, values.length - 1 - i);
    let sum = 0;
    for (let k = i - r; k <= i + r; k++) sum += values[k];
    return sum / (2 * r + 1);
  });
}

/**
 * Total climb and drop. A height change only counts once it exceeds `threshold`
 * metres. Without that, GPS noise on flat ground adds up to hundreds of metres.
 */
export function climb(
  heights: (number | null)[],
  { threshold = 3, radius = 0 }: { threshold?: number; radius?: number } = {},
): { ascent: number; descent: number } | null {
  const known = heights.filter((h): h is number => h !== null);
  if (known.length < 2) return null;
  const values = smooth(known, radius);
  let ascent = 0;
  let descent = 0;
  let ref = values[0];
  for (const v of values) {
    if (v - ref >= threshold) {
      ascent += v - ref;
      ref = v;
    } else if (ref - v >= threshold) {
      descent += ref - v;
      ref = v;
    }
  }
  return { ascent, descent };
}

export interface HikeStats {
  distance: number;
  ascent: number;
  descent: number;
  movingMs: number;
}

const MIN_MOVING_SPEED = 0.3; // m/s

export function hikeStats(points: TrackPoint[]): HikeStats {
  const stats: HikeStats = { distance: 0, ascent: 0, descent: 0, movingMs: 0 };
  // Pauses split a hike into segments. The gap between two segments is not walked distance.
  for (const segment of segments(points)) {
    for (let i = 1; i < segment.length; i++) {
      const d = distance(segment[i - 1], segment[i]);
      const ms = segment[i].t - segment[i - 1].t;
      stats.distance += d;
      if (ms > 0 && d / (ms / 1000) >= MIN_MOVING_SPEED) stats.movingMs += ms;
    }
    const c = climb(
      segment.map((p) => p.ele),
      { threshold: 5, radius: 3 },
    );
    if (c) {
      stats.ascent += c.ascent;
      stats.descent += c.descent;
    }
  }
  return stats;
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

export interface Fix {
  lat: number;
  lng: number;
  ele: number | null;
  accuracy: number | null;
  t: number;
}

/** A phone without a height for a position reports 0 m, with an accuracy of 0 or less. */
export function knownHeight(altitude?: number | null, accuracy?: number | null): number | null {
  if (altitude == null) return null;
  // Before version 8, Android gives no accuracy at all.
  return (accuracy == null ? altitude !== 0 : accuracy > 0) ? altitude : null;
}

const MAX_ACCURACY = 35; // m
const MAX_SPEED = 60; // m/s, so trains and cable cars still pass

/** Decides whether a raw GPS fix is good enough to store. */
export function acceptFix(
  fix: Fix,
  segmentStartedAt: number,
  previous: { lat: number; lng: number; t: number } | null,
  maxAccuracy = MAX_ACCURACY,
): boolean {
  if (fix.accuracy === null || fix.accuracy < 0 || fix.accuracy > maxAccuracy) return false;
  // iOS first delivers a cached position from before the start.
  if (fix.t < segmentStartedAt) return false;
  if (!previous) return true;
  const seconds = (fix.t - previous.t) / 1000;
  if (seconds <= 0) return false;
  return distance(previous, fix) / seconds <= MAX_SPEED;
}

/**
 * The phone may answer with a position from a moment before the start. The person still stands there, so it counts as the
 * first point. Otherwise that would only come after some metres of walking.
 */
export const startTime = (t: number, startedAt: number) => (t < startedAt && startedAt - t <= 10_000 ? startedAt : t);

/** Walking time after DIN 33466: 4 km/h, 300 m/h up, 500 m/h down. */
export function walkingTimeMs(dist: number, ascent: number | null, descent: number | null): number {
  const flat = dist / 4000;
  const vertical = (ascent ?? 0) / 300 + (descent ?? 0) / 500;
  return (Math.max(flat, vertical) + Math.min(flat, vertical) / 2) * 3600000;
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
