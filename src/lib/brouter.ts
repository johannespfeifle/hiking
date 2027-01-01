import { distance, pathLength } from './geo';
import type { LngLat, Pt, Sport, Way } from './types';
import { readWay } from './ways';

/** The router found no walkable connection. Asking again would give the same answer. */
export class NoPathError extends Error {}

/** Leaves out paths above SAC grade T3 and all via ferratas. */
const PROFILE = 'hiking-mountain';
/** Paths before gravel before asphalt. Stronger values made some routes worse, with more road or a long way round. */
const PREFER_PATHS = 3;

/** For a ride, its usual profile for bikes, which scripts/trails uses as well. */
export function routeUrl(from: LngLat, to: LngLat, sport: Sport = 'hike'): string {
  const lonlats = [from, to].map((p) => p.map((v) => v.toFixed(6)).join(',')).join('|');
  const profile = sport === 'ride' ? 'trekking' : PROFILE;
  const taste = sport === 'ride' ? '' : `&profile:path_preference=${PREFER_PATHS}`;
  return `https://brouter.de/brouter?lonlats=${encodeURIComponent(lonlats)}&profile=${profile}&alternativeidx=0&format=geojson${taste}`;
}

/** The ways along a route: each entry ends that many metres after the start. */
function readWays(messages: unknown): { end: number; way: Way | null }[] {
  if (!Array.isArray(messages) || !Array.isArray(messages[0])) return [];
  const [names, ...rows] = messages as unknown[][];
  const length = names.indexOf('Distance');
  const tags = names.indexOf('WayTags');
  if (length < 0 || tags < 0) return [];
  let end = 0;
  return rows.map((row) => ({ end: (end += Number(row[length]) || 0), way: readWay(String(row[tags])) }));
}

/** Reads an answer of the server. Errors arrive as plain text, not as JSON. */
export function parseRoute(body: string): Pt[] {
  let feature: { geometry?: { coordinates?: unknown }; properties?: { messages?: unknown } } | undefined;
  try {
    feature = JSON.parse(body)?.features?.[0];
  } catch {
    // The server stops work when it is busy. Asking again helps.
    if (body.includes('operation killed')) throw new Error('The router is busy');
    throw new NoPathError(body.trim().slice(0, 200) || 'Empty answer');
  }
  const coordinates = feature?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length === 0) throw new NoPathError('No route in the answer');
  const points = coordinates.map(([lng, lat]): Pt => {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) throw new NoPathError('Unreadable route');
    return { lng, lat, ele: null };
  });
  const ways = readWays(feature?.properties?.messages);
  if (ways.length === 0) return points;
  // The server rounds and measures a little differently, so its lengths are fitted to the line.
  const scale = ways[ways.length - 1].end / (pathLength(points) || 1);
  let at = 0;
  let next = 0;
  return points.map((p, i) => {
    if (i === 0) return p;
    const step = distance(points[i - 1], p) * scale;
    while (next < ways.length - 1 && ways[next].end < at + step / 2) next++;
    at += step;
    const { way } = ways[next];
    return way ? { ...p, way } : p;
  });
}

const NEAR = 30; // metres

/** Joins the sections of a route. Sections without a trail become straight lines. */
export function joinLegs(waypoints: LngLat[], legs: (Pt[] | null)[]): Pt[] {
  const spots = waypoints.map(([lng, lat]): Pt => ({ lng, lat, ele: null }));
  const path = spots.slice(0, 1);
  // The trail may start and end a few metres from the tapped points, so always connect them.
  const add = (p: Pt, way = p.way) => {
    const last = path[path.length - 1];
    const d = distance(last, p);
    if (last.lat !== p.lat || last.lng !== p.lng) path.push(way && (p.way || d <= NEAR) ? { ...p, way } : p);
  };
  for (let i = 1; i < spots.length; i++) {
    const leg = legs[i - 1];
    leg?.forEach((p, k) => add(p, k === 0 ? (p.way ?? leg[1]?.way) : p.way));
    add(spots[i], leg?.[leg.length - 1].way);
  }
  return path;
}

const SAME = 1e-7; // degrees, about 1 cm

/**
 * The reverse of joinLegs, for a saved route: what lies between each two tapped points, with its ground. Null for
 * straight lines, since those are sections for which no trail could be loaded.
 */
export function splitLegs(waypoints: LngLat[], points: Pt[]): (Pt[] | null)[] {
  const legs: (Pt[] | null)[] = [];
  let from = 0;
  for (let i = 0; i < waypoints.length; i++) {
    const [lng, lat] = waypoints[i];
    const at = points.findIndex((p, k) => k >= from && Math.abs(p.lng - lng) < SAME && Math.abs(p.lat - lat) < SAME);
    // The line does not belong to these points.
    if (at === -1) return waypoints.slice(1).map(() => null);
    if (i > 0) {
      const [x, y] = [lng - points[from].lng, lat - points[from].lat];
      // With the tapped point at the end, because it knows the ground of the last metres.
      const leg = points.slice(from + 1, at + 1);
      const straight = leg.every((p) => !p.way && Math.abs(x * (p.lat - points[from].lat) - y * (p.lng - points[from].lng)) < 1e-9);
      legs.push(straight ? null : leg.map((p) => ({ ...p, ele: null })));
    }
    from = at;
  }
  return legs;
}
