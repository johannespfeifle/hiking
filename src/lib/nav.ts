import { climbsAlong } from './climb';
import { splitDays, type PlanPoints } from './days';
import { distance, walkingTimeMs } from './geo';
import type { LngLat, Pt } from './types';

/** Follows a line. Needs neither network nor map, so it also works with the screen off. */
export interface NavLine {
  points: Pt[];
  /** Metres walked at each point. */
  at: number[];
  /** Climb and drop up to each point, or null without heights. */
  up: number[] | null;
  down: number[] | null;
  bends: { at: number; angle: number }[];
}

export interface NavPosition {
  lat: number;
  lng: number;
  accuracy: number | null;
}

export interface NavState {
  /** Metres along the line. */
  progress: number;
  /** Metres from the line. */
  offset: number;
  /** Compass direction back to the line, in degrees. */
  back: number;
  /** False until the line was reached once, so that walking up to the start raises no alarm. */
  joined: boolean;
  off: boolean;
  /** How many positions in a row were away from the line. */
  strikes: number;
  arrived: boolean;
}

export type NavEvent = 'off' | 'back' | 'arrived';

const M_PER_DEG = 111195;
const rad = Math.PI / 180;
const OFF = 50; // m
const ON = 30; // m
const STRIKES = 3;

/** Metres east and north of `from`. Exact enough for the short distances used here. */
function delta(from: { lat: number; lng: number }, to: { lat: number; lng: number }): [number, number] {
  return [(to.lng - from.lng) * M_PER_DEG * Math.cos(from.lat * rad), (to.lat - from.lat) * M_PER_DEG];
}

const bearing = ([x, y]: [number, number]) => (Math.atan2(x, y) / rad + 360) % 360;

export function prepareLine(input: Pt[]): NavLine {
  // Repeated points have no direction.
  const points = input.filter((p, i) => i === 0 || p.lat !== input[i - 1].lat || p.lng !== input[i - 1].lng);
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(...delta(points[i - 1], points[i])));

  // The same rules as for the numbers of the route itself.
  const { up, down } = climbsAlong(points) ?? { up: null, down: null };
  const line = { points, at, up, down, bends: [] as NavLine['bends'] };
  const REACH = 25;
  let best: { at: number; angle: number } | null = null;
  for (let i = 1; i < points.length - 1; i++) {
    const before = pointAt(line, at[i] - REACH);
    const after = pointAt(line, at[i] + REACH);
    const turn = bearing(delta(points[i], after)) - bearing(delta(before, points[i]));
    const angle = ((turn + 540) % 360) - 180;
    if (Math.abs(angle) >= 45) {
      if (best && at[i] - best.at <= REACH * 2) {
        if (Math.abs(angle) > Math.abs(best.angle)) best = { at: at[i], angle };
        continue;
      }
      if (best) line.bends.push(best);
      best = { at: at[i], angle };
    }
  }
  if (best) line.bends.push(best);
  return line;
}

/** Position of the last point at or before `d`. */
function indexAt(line: NavLine, d: number): number {
  let lo = 0;
  let hi = line.at.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (line.at[mid] <= d) lo = mid;
    else hi = mid - 1;
  }
  return Math.min(lo, Math.max(0, line.at.length - 2));
}

function interpolate(line: NavLine, values: number[], d: number): number {
  const i = indexAt(line, d);
  if (i + 1 >= values.length) return values[i];
  const t = Math.max(0, Math.min(1, (d - line.at[i]) / (line.at[i + 1] - line.at[i])));
  return values[i] + (values[i + 1] - values[i]) * t;
}

function pointAt(line: NavLine, d: number): { lat: number; lng: number } {
  const i = indexAt(line, d);
  const a = line.points[i];
  const b = line.points[i + 1];
  const t = Math.max(0, Math.min(1, (d - line.at[i]) / (line.at[i + 1] - line.at[i])));
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

/**
 * Closest spot on the line between two distances. With `next`, spots before `from` are left out, and
 * if the line comes by again later, that only counts if it is more than 10 m closer.
 */
function closest(line: NavLine, p: NavPosition, from: number, to: number, next = false) {
  let result = { progress: 0, offset: Infinity, back: 0 };
  for (let i = indexAt(line, Math.max(0, from)); i < line.points.length - 1 && line.at[i] <= to; i++) {
    const a = delta(p, line.points[i]);
    const b = delta(p, line.points[i + 1]);
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const first = next ? Math.max(0, (from - line.at[i]) / (line.at[i + 1] - line.at[i])) : 0;
    const t = Math.max(first, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy)));
    const spot: [number, number] = [a[0] + dx * t, a[1] + dy * t];
    const offset = Math.hypot(...spot);
    const again = next && line.at[i] - result.progress > 100;
    if (offset < result.offset - (again ? 10 : 0)) {
      result = { progress: line.at[i] + (line.at[i + 1] - line.at[i]) * t, offset, back: bearing(spot) };
    }
  }
  return result;
}

export const offsetFrom = (line: NavLine, p: { lat: number; lng: number }) =>
  closest(line, { ...p, accuracy: null }, 0, Infinity).offset;

export const START: NavState = {
  progress: 0, offset: 0, back: 0, joined: false, off: false, strikes: 0, arrived: false,
};

export function advance(line: NavLine, state: NavState, p: NavPosition): { state: NavState; event: NavEvent | null } {
  if (line.points.length < 2) return { state, event: null };
  // A poor signal must not look like a wrong turn.
  const limit = Math.max(OFF, (p.accuracy ?? 0) * 1.5);
  // Look near the last position first. Otherwise a way out and back would jump between its two halves.
  let spot = closest(line, p, state.progress - 200, state.progress + 500);
  if (spot.offset > ON) {
    const anywhere = closest(line, p, 0, Infinity);
    if (anywhere.offset < Math.min(limit, spot.offset - ON)) spot = anywhere;
  }
  const strikes = spot.offset > limit ? state.strikes + 1 : 0;
  const joined = state.joined || spot.offset <= limit;
  const off = joined && (state.off ? spot.offset > Math.max(ON, (p.accuracy ?? 0) * 1.5) : strikes >= STRIKES);
  const total = line.at[line.at.length - 1];
  const progress = joined && strikes === 0 ? spot.progress : state.progress;
  const arrived = state.arrived || (joined && !off && strikes === 0 && total - progress < 40);
  const event = arrived && !state.arrived ? 'arrived' : off && !state.off ? 'off' : !off && state.off ? 'back' : null;
  return { state: { progress, offset: spot.offset, back: spot.back, joined, off, strikes, arrived }, event };
}

/** After a restart of the app: where the points recorded so far led to. */
export function replay(line: NavLine, walked: { lat: number; lng: number; accuracy?: number | null }[]): NavState {
  let state = START;
  for (const { lat, lng, accuracy = null } of walked) state = advance(line, state, { lat, lng, accuracy }).state;
  return state;
}

/**
 * To change a route on the way: its tapped points, and between those already passed and the others, where the person is now. So what was walked
 * stays, and the new way begins here. `day` is the one that is being walked, or null for all.
 */
export function planFromHere(plan: PlanPoints, line: NavLine, state: NavState, day: number | null, [lng, lat]: LngLat): PlanPoints {
  const days = splitDays(plan.waypoints, plan.overnight);
  const first = day === null ? 0 : days.slice(0, day).reduce((sum, d) => sum + d.length - 1, 0);
  const own = (day !== null && days[day]) || plan.waypoints;
  let passed = 0;
  for (let from = 0; state.joined && passed < own.length; passed++) {
    const [x, y] = own[passed];
    const at = line.points.findIndex((p, i) => i >= from && Math.abs(p.lng - x) < 1e-7 && Math.abs(p.lat - y) < 1e-7);
    if (at < 0 || line.at[at] > state.progress) break;
    from = at + 1;
  }
  const here = first + passed;
  const near = [plan.waypoints[here - 1], plan.waypoints[here]].some((p) => p && distance({ lng: p[0], lat: p[1] }, { lng, lat }) < 30);
  // Before the first or behind the last point of a day, it would belong to another one.
  const outside = (passed === 0 && first > 0) || (passed === own.length && here < plan.waypoints.length);
  if (near || outside) return { waypoints: plan.waypoints, overnight: plan.overnight };
  return {
    waypoints: [...plan.waypoints.slice(0, here), [lng, lat], ...plan.waypoints.slice(here)],
    overnight: plan.overnight.map((i) => (i >= here ? i + 1 : i)),
  };
}

export interface Ahead {
  distance: number;
  up: number | null;
  down: number | null;
}

/** What lies between two distances along the line. */
export function ahead(line: NavLine, from: number, to = Infinity): Ahead {
  const end = Math.min(to, line.at[line.at.length - 1]);
  const part = (v: number[] | null) => v && Math.max(0, interpolate(line, v, end) - interpolate(line, v, from));
  return { distance: Math.max(0, end - from), up: part(line.up), down: part(line.down) };
}

/** How this person walks compared to the usual walking time. 1.2 means 20 % slower. */
export function paceOf(walked: { distance: number; ascent: number; descent: number; movingMs: number }): number {
  if (walked.distance < 1000) return 1;
  const usual = walkingTimeMs(walked.distance, walked.ascent, walked.descent);
  return Math.max(0.5, Math.min(2, walked.movingMs / usual));
}

/** Walking time to the end, without breaks. */
export function timeLeft(line: NavLine, progress: number, pace: number): number {
  const rest = ahead(line, progress);
  return walkingTimeMs(rest.distance, rest.up, rest.down) * pace;
}

export function nextBend(line: NavLine, progress: number): { distance: number; text: string } | null {
  const bend = line.bends.find((b) => b.at > progress + 5);
  if (!bend) return null;
  const side = bend.angle < 0 ? 'left' : 'right';
  return { distance: bend.at - progress, text: Math.abs(bend.angle) >= 110 ? `sharp ${side}` : side };
}

const NEAR = 150; // m

/** The places next to the line. This takes a while with many places, but is only needed once per line. */
export const placesNear = <T extends { lat: number; lng: number }>(line: NavLine, places: T[]) =>
  places.filter((p) => offsetFrom(line, p) <= NEAR);

/** Places near the rest of the line, nearest first. A way out and back passes them twice, and the next time counts. */
export function placesAhead<T extends { lat: number; lng: number }>(line: NavLine, progress: number, places: T[]) {
  return places
    .map((place) => ({ place, ...closest(line, { ...place, accuracy: null }, progress, Infinity, true) }))
    .filter((p) => p.offset <= NEAR && p.progress > progress + 20)
    .map((p) => ({ place: p.place, distance: p.progress - progress }))
    .sort((a, b) => a.distance - b.distance);
}

export const compass = (degrees: number) =>
  ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(degrees / 45) % 8];
