import type { LngLat } from './types';

/** The router found no walkable connection. Asking again would give the same answer. */
export class NoPathError extends Error {}

/** Leaves out paths above SAC grade T3 and all via ferratas. */
const PROFILE = 'hiking-mountain';

export function routeUrl(from: LngLat, to: LngLat): string {
  const lonlats = [from, to].map((p) => p.map((v) => v.toFixed(6)).join(',')).join('|');
  return `https://brouter.de/brouter?lonlats=${encodeURIComponent(lonlats)}&profile=${PROFILE}&alternativeidx=0&format=geojson`;
}

/** Reads an answer of the server. Errors arrive as plain text, not as JSON. */
export function parseRoute(body: string): LngLat[] {
  let coordinates: unknown;
  try {
    coordinates = JSON.parse(body)?.features?.[0]?.geometry?.coordinates;
  } catch {
    throw new NoPathError(body.trim().slice(0, 200) || 'Empty answer');
  }
  if (!Array.isArray(coordinates) || coordinates.length === 0) throw new NoPathError('No route in the answer');
  return coordinates.map(([lng, lat]) => {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) throw new NoPathError('Unreadable route');
    return [lng, lat];
  });
}

/** Joins the sections of a route. Sections without a trail become straight lines. */
export function joinLegs(waypoints: LngLat[], legs: (LngLat[] | null)[]): LngLat[] {
  const path: LngLat[] = waypoints.slice(0, 1);
  const add = (p: LngLat) => {
    const last = path[path.length - 1];
    if (last[0] !== p[0] || last[1] !== p[1]) path.push(p);
  };
  for (let i = 1; i < waypoints.length; i++) {
    legs[i - 1]?.forEach(add);
    // The trail may end a few metres from the tapped point, so always connect the two.
    add(waypoints[i]);
  }
  return path;
}
