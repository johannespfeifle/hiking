import { useEffect, useMemo, useState } from 'react';
import { joinLegs, NoPathError, parseRoute, routeUrl, splitLegs } from '../lib/brouter';
import { measure, splitDays, type Measured } from '../lib/days';
import { densify } from '../lib/geo';
import type { LngLat, Pt, Route } from '../lib/types';
import { measureWithHeights } from './heights';

type Leg = Pt[] | 'no-path';
const legs = new Map<string, Leg>();
const legKey = (a: LngLat, b: LngLat) => `${a}|${b}`;

/** Before editing a saved route: keeps its trails, so that they are not loaded again. That would fail offline. */
export function reuseTrails({ waypoints, points }: Route) {
  if (!waypoints) return;
  splitLegs(waypoints, points).forEach((leg, i) => {
    if (leg) legs.set(legKey(waypoints[i], waypoints[i + 1]), leg);
  });
}

async function fetchLeg(a: LngLat, b: LngLat): Promise<Leg> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 20000);
  try {
    const res = await fetch(routeUrl(a, b), { signal: abort.signal });
    if (res.status === 429 || res.status >= 500) throw new Error(`Routing: HTTP ${res.status}`);
    return parseRoute(await res.text());
  } catch (e) {
    if (e instanceof NoPathError) return 'no-path';
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export interface PlannedRoute {
  /** The line on the map, one for each day. */
  paths: Pt[][];
  measured: Measured;
  status: 'routing' | 'heights' | 'done';
  problem: string | null;
}

/** Turns tapped points into a route along trails, then adds heights. */
export function usePlannedRoute(waypoints: LngLat[], overnight: number[], followTrails: boolean): PlannedRoute {
  // Counts loaded sections, so that each one appears on the map as soon as it arrives.
  const [loaded, setLoaded] = useState(0);
  const [routed, setRouted] = useState<{ for: LngLat[]; offline: boolean } | null>(null);
  const [heights, setHeights] = useState<{ for: Pt[][]; measured: Measured | null } | null>(null);

  useEffect(() => {
    if (!followTrails || waypoints.length < 2) return;
    let cancelled = false;
    // Wait for a pause in tapping, then ask for one section at a time to go easy on the free server.
    const timer = setTimeout(async () => {
      let offline = false;
      for (let i = 1; i < waypoints.length && !cancelled && !offline; i++) {
        const key = legKey(waypoints[i - 1], waypoints[i]);
        if (legs.has(key)) continue;
        try {
          const ask = () => fetchLeg(waypoints[i - 1], waypoints[i]);
          const leg = await ask().catch(async () => {
            await new Promise((ok) => setTimeout(ok, 1500));
            return ask();
          });
          legs.set(key, leg);
          if (!cancelled) setLoaded((n) => n + 1);
        } catch {
          offline = true;
        }
      }
      if (!cancelled) setRouted({ for: waypoints, offline });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [waypoints, followTrails]);

  const routing = followTrails && waypoints.length >= 2 && routed?.for !== waypoints;

  const { paths, noPath } = useMemo(() => {
    const leg = (a: LngLat, b: LngLat) => (followTrails ? legs.get(legKey(a, b)) : undefined);
    const found = waypoints.slice(1).map((p, i) => leg(waypoints[i], p));
    return {
      paths: splitDays(waypoints, overnight).map((day) =>
        joinLegs(day, day.slice(1).map((p, i) => {
          const l = leg(day[i], p);
          return Array.isArray(l) ? l : null;
        })),
      ),
      noPath: found.filter((l) => l === 'no-path').length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waypoints, overnight, followTrails, loaded]);

  const flat = useMemo(() => measure(paths.map((p) => densify(p))), [paths]);

  useEffect(() => {
    if (routing || waypoints.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const measured = await measureWithHeights(paths.map((p) => densify(p))).catch(() => null);
      if (!cancelled) setHeights({ for: paths, measured });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [paths, routing, waypoints]);

  const current = heights?.for === paths ? heights : null;
  let problem: string | null = null;
  if (!routing && followTrails && routed?.offline) {
    problem = 'The trail service could not be reached. Missing sections are straight lines.';
  } else if (!routing && noPath > 0) {
    problem = 'No suitable trail was found for part of the route. That part is a straight line.';
  } else if (current?.measured === null) {
    problem = 'Heights could not be loaded. You can save now and load them later.';
  }
  return {
    paths,
    measured: current?.measured ?? flat,
    status: routing ? 'routing' : current ? 'done' : 'heights',
    problem,
  };
}
