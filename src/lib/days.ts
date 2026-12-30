import { climbsAlong } from './climb';
import { nearest, pathLength } from './geo';
import type { Day, LngLat, Pt, Route } from './types';

/** Cuts a list at the overnight stops. A stop belongs to both days, as end and as start. */
export function splitDays<T>(items: T[], overnight: number[]): T[][] {
  const last = items.length - 1;
  // A stop at the very end is allowed while planning: the next tapped point then starts a new day.
  const cuts = [...new Set(overnight)].filter((i) => i > 0 && i < last).sort((a, b) => a - b);
  return [...cuts, last].map((end, i) => items.slice(i === 0 ? 0 : cuts[i - 1], end + 1));
}

export interface Measured {
  points: Pt[];
  days: Day[];
  distance: number;
  /** Null when no height data is known. */
  ascent: number | null;
  descent: number | null;
  /** See Route. */
  heights: number | null;
}

/** Joins the days into one route and measures each of them. `heights` says where its heights are from, see Route. */
export function measure(dayPoints: Pt[][], heights: number | null = null): Measured {
  const points: Pt[] = [];
  const days = dayPoints.map((day, i): Day => {
    for (const p of i === 0 ? day : day.slice(1)) points.push(p);
    const c = climbsAlong(day);
    return {
      end: points.length - 1,
      distance: pathLength(day),
      ascent: c?.up.at(-1) ?? null,
      descent: c?.down.at(-1) ?? null,
    };
  });
  const total = (key: 'ascent' | 'descent') =>
    days.reduce<number | null>((sum, d) => (sum === null || d[key] === null ? null : sum + d[key]), 0);
  return {
    points,
    days,
    distance: days.reduce((sum, d) => sum + d.distance, 0),
    ascent: total('ascent'),
    descent: total('descent'),
    heights,
  };
}

/** Without a connection, heights cannot be loaded. Those of the saved route still fit if its line is the same. */
export function keepHeights(measured: Measured, plan: PlanPoints, saved: Route | null): Measured {
  if (measured.ascent !== null || !saved || saved.ascent === null) return measured;
  const same =
    JSON.stringify(plan.waypoints) === JSON.stringify(saved.waypoints) &&
    measured.days.length === saved.days.length &&
    measured.days.every((d, i) => Math.abs(d.distance - saved.days[i].distance) < 1);
  if (!same) return measured;
  const { points, days, distance, ascent, descent, heights = null } = saved;
  return { points, days, distance, ascent, descent, heights };
}

export const dayPoints = (points: Pt[], days: Day[]): Pt[][] =>
  days.map((d, i) => points.slice(i === 0 ? 0 : days[i - 1].end, d.end + 1));

export interface PlanPoints {
  waypoints: LngLat[];
  /** Positions in `waypoints` where a day ends. */
  overnight: number[];
  /** How it was before a point was moved, to take that back. */
  before?: PlanPoints;
}

export function toggleOvernight(plan: PlanPoints, index: number): PlanPoints {
  if (index <= 0 || index >= plan.waypoints.length) return plan;
  const overnight = plan.overnight.includes(index)
    ? plan.overnight.filter((i) => i !== index)
    : [...plan.overnight, index];
  return { ...plan, overnight };
}

/** Puts a point somewhere else. Others at exactly the same spot go along, so that a loop stays closed. */
export function movePoint(plan: PlanPoints, index: number, to: LngLat): PlanPoints {
  const from = plan.waypoints[index];
  if (!from) return plan;
  return { waypoints: plan.waypoints.map((p) => (isSame(p, from) ? to : p)), overnight: plan.overnight, before: plan };
}

export const isSame = (a: LngLat, b: LngLat) => a[0] === b[0] && a[1] === b[1];

/** Takes back the last step: a move if nothing came after it, else the end of a day, else the last point. */
export function undo(plan: PlanPoints): PlanPoints {
  const { waypoints, overnight, before } = plan;
  const last = waypoints.length - 1;
  if (before && before.waypoints.length === waypoints.length && before.overnight.join() === overnight.join()) return { before: undefined, ...before };
  if (overnight.includes(last)) return toggleOvernight(plan, last);
  return { ...plan, waypoints: waypoints.slice(0, -1) };
}

/** A tap on an existing point starts or ends a night there. Any other tap adds a point. */
export function tap(plan: PlanPoints, at: LngLat, zoom: number): PlanPoints {
  const hit = tappedPoint(plan, at, zoom);
  return hit > 0 ? toggleOvernight(plan, hit) : { ...plan, waypoints: [...plan.waypoints, at] };
}

/** The point of the plan under a finger, or -1. The start is left out, so that tapping it closes a loop. */
export const tappedPoint = (plan: PlanPoints, at: LngLat, zoom: number): number =>
  nearest(plan.waypoints.map(([lng, lat], i) => (i === 0 ? null : { lng, lat })), at, zoom);

/** The point that a long press or the mouse takes hold of, or -1. Here the start counts too. */
export const heldPoint = (plan: PlanPoints, at: LngLat, zoom: number): number =>
  nearest(plan.waypoints.map(([lng, lat]) => ({ lng, lat })), at, zoom);
