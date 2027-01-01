import { useEffect, useMemo, useState } from 'react';
import { joinLegs, NoPathError, parseRoute, routeUrl, splitLegs } from '../lib/brouter';
import { measure, splitDays, type Measured } from '../lib/days';
import { distance } from '../lib/geo';
import { findTrail } from '../lib/trails';
import { toSport } from '../lib/sports';
import type { LngLat, Pt, Route, Sport } from '../lib/types';
import { measureWithHeights } from './heights';
import { loadSquare, prepareTrails } from './trails';

type Leg = Pt[] | 'no-path';
const legs = new Map<string, Leg>();
/** Each sport has its own way between the same two points. */
const legKey = (sport: Sport, a: LngLat, b: LngLat) => `${sport}|${a}|${b}`;
const spot = ([lng, lat]: LngLat) => ({ lng, lat });
const LONG = 50_000; // metres

/** Before editing a saved route: keeps its trails, so that they are not loaded again. That would fail offline. */
export function reuseTrails({ waypoints, points, sport }: Route) {
  if (!waypoints) return;
  splitLegs(waypoints, points).forEach((leg, i) => {
    if (leg) legs.set(legKey(toSport(sport), waypoints[i], waypoints[i + 1]), leg);
  });
}

async function askServer(sport: Sport, a: LngLat, b: LngLat): Promise<Leg> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 20000);
  try {
    const res = await fetch(routeUrl(a, b, sport), { signal: abort.signal });
    // 400 means that there is no way. Everything else is about the server, such as 403 when it had enough requests.
    if (!res.ok && res.status !== 400) throw new Error(`Routing: HTTP ${res.status}`);
    return parseRoute(await res.text());
  } catch (e) {
    if (e instanceof NoPathError) return 'no-path';
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** The server is free and often busy, so it gets one question at a time. */
let server: Promise<unknown> = Promise.resolve();
let failed = 0;
function queueAtServer(sport: Sport, a: LngLat, b: LngLat): Promise<Leg> {
  const asking = Date.now();
  const answer = server.then(async () => {
    // Without a connection, all that wait would take their time to fail, one after the other.
    if (failed > asking) throw new Error('The server did not answer the question before');
    const start = Date.now();
    return askServer(sport, a, b).catch(async (e) => {
      // A busy server often refuses at once and answers a moment later. After a long wait, a second one would not be better.
      if (Date.now() - start > 8000) throw e;
      await new Promise((ok) => setTimeout(ok, 1500));
      return askServer(sport, a, b);
    });
  });
  server = answer.catch(() => {
    failed = Date.now();
  });
  return answer;
}

/** Sections that are being looked for. The next tap must not start them again. */
const asked = new Map<string, Promise<Leg>>();
/** Looks for the way inside the app, and asks the server only where the app has no trails. That one knows ways for walking and for bikes, but none for running. */
function findLeg(sport: Sport, a: LngLat, b: LngLat): Promise<Leg> {
  const key = legKey(sport, a, b);
  let leg = asked.get(key);
  if (!leg) {
    leg = findTrail(a, b, (x, y) => loadSquare(sport, x, y), sport)
      .catch((e): Leg | Promise<Leg> => (e instanceof NoPathError ? 'no-path' : queueAtServer(sport, a, b)))
      .then((found) => {
        legs.set(key, found);
        return found;
      })
      .finally(() => asked.delete(key));
    asked.set(key, leg);
  }
  return leg;
}

export interface PlannedRoute {
  /** The line on the map, one for each day. */
  paths: Pt[][];
  measured: Measured;
  status: 'routing' | 'heights' | 'done';
  problem: string | null;
}

/** Turns tapped points into a route along trails, then adds heights. */
export function usePlannedRoute(waypoints: LngLat[], overnight: number[], followTrails: boolean, sport: Sport): PlannedRoute {
  // Counts loaded sections, so that each one appears on the map as soon as it arrives.
  const [loaded, setLoaded] = useState(0);
  const [routed, setRouted] = useState<{ for: LngLat[]; sport: Sport; offline: boolean } | null>(null);
  const [heights, setHeights] = useState<{ for: Pt[][]; measured: Measured | null } | null>(null);

  const first = followTrails && waypoints.length === 1 ? waypoints[0] : null;
  useEffect(() => {
    if (first) prepareTrails(sport, first);
  }, [first, sport]);

  useEffect(() => {
    if (!followTrails || waypoints.length < 2) return;
    let cancelled = false;
    (async () => {
      const found = await Promise.all(waypoints.slice(1).map(async (b, i) => {
        if (legs.has(legKey(sport, waypoints[i], b))) return true;
        try {
          await findLeg(sport, waypoints[i], b);
          if (!cancelled) setLoaded((n) => n + 1);
          return true;
        } catch {
          return false;
        }
      }));
      if (!cancelled) setRouted({ for: waypoints, sport, offline: found.includes(false) });
    })();
    return () => {
      cancelled = true;
    };
  }, [waypoints, followTrails, sport]);

  const routing = followTrails && waypoints.length >= 2 && (routed?.for !== waypoints || routed.sport !== sport);

  const { paths, noPath } = useMemo(() => {
    const leg = (a: LngLat, b: LngLat) => (followTrails ? legs.get(legKey(sport, a, b)) : undefined);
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
  }, [waypoints, overnight, followTrails, sport, loaded]);

  const flat = useMemo(() => measure(paths), [paths]);

  useEffect(() => {
    if (routing || waypoints.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const measured = await measureWithHeights(paths).catch(() => null);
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
    // Outside of our own trails, the server gives up on long sections.
    const long = waypoints.slice(1).some((b, i) => !legs.has(legKey(sport, waypoints[i], b)) && distance(spot(waypoints[i]), spot(b)) > LONG);
    problem = long
      ? 'No way was found for such a long section, so it is a straight line. Undo it, and tap points that are at most 50 km apart.'
      : 'The trail service could not be reached. Missing sections are straight lines.';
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
