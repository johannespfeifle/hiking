import { climb, nearest, pathLength } from './geo';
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
}

/** Joins the days into one route and measures each of them. */
export function measure(dayPoints: Pt[][]): Measured {
  const points: Pt[] = [];
  const days = dayPoints.map((day, i): Day => {
    for (const p of i === 0 ? day : day.slice(1)) points.push(p);
    const c = climb(day.map((p) => p.ele));
    return {
      end: points.length - 1,
      distance: pathLength(day),
      ascent: c?.ascent ?? null,
      descent: c?.descent ?? null,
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
  const { points, days, distance, ascent, descent } = saved;
  return { points, days, distance, ascent, descent };
}

export const dayPoints = (points: Pt[], days: Day[]): Pt[][] =>
  days.map((d, i) => points.slice(i === 0 ? 0 : days[i - 1].end, d.end + 1));

export interface PlanPoints {
  waypoints: LngLat[];
  /** Positions in `waypoints` where a day ends. */
  overnight: number[];
}

export function toggleOvernight(plan: PlanPoints, index: number): PlanPoints {
  if (index <= 0 || index >= plan.waypoints.length) return plan;
  const overnight = plan.overnight.includes(index)
    ? plan.overnight.filter((i) => i !== index)
    : [...plan.overnight, index];
  return { ...plan, overnight };
}

/** Takes back the last step: first the end of a day, then the point itself. */
export function undo(plan: PlanPoints): PlanPoints {
  const last = plan.waypoints.length - 1;
  if (plan.overnight.includes(last)) return toggleOvernight(plan, last);
  return { waypoints: plan.waypoints.slice(0, -1), overnight: plan.overnight };
}

/** A tap on an existing point starts or ends a night there. Any other tap adds a point. */
export function tap(plan: PlanPoints, at: LngLat, zoom: number): PlanPoints {
  const hit = tappedPoint(plan, at, zoom);
  return hit > 0 ? toggleOvernight(plan, hit) : { ...plan, waypoints: [...plan.waypoints, at] };
}

/** The point of the plan under a finger, or -1. The start is left out, so that tapping it closes a loop. */
export const tappedPoint = (plan: PlanPoints, at: LngLat, zoom: number): number =>
  nearest(plan.waypoints.map(([lng, lat], i) => (i === 0 ? null : { lng, lat })), at, zoom);
