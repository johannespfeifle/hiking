import { store } from '../data';
import { distance, inSwitzerland } from '../lib/geo';
import { osmKindUrl, osmTownUrl, readNearestName, readTown, type Spot } from '../lib/osmSearch';
import { isUnnamed, readSwissName, swissNamesUrl, tripName, unnamed } from '../lib/routeNames';
import type { LngLat, Route } from '../lib/types';
import { askOsm } from './osm';
import { getJson } from './request';

const NEAR = 150; // m
const FAR = 300; // m, for summits
const SERVICE = 'The search for names';
const busy = new Set<string>();
/** Remembers which name the app gave, so that it never replaces one that was typed. */
const given = (id: string) => `givenName/${id}`;

/** What was asked since the app was opened. A plan asks for its points, and later for the first and the last one again. */
const asked = new Map<string, Promise<string | null>>();
export const spotKey = ({ lat, lng }: Spot) => `${lat.toFixed(5)},${lng.toFixed(5)}`;

export async function nameOf(spot: Spot): Promise<string | null> {
  const [place] = store.places().filter((p) => !p.rough).map((p) => ({ name: p.name.trim(), far: distance(p, spot) }))
    .filter((p) => p.name && p.far <= NEAR).sort((a, b) => a.far - b.far);
  if (place) return place.name;
  const key = spotKey(spot);
  if (!asked.has(key)) {
    const answer = ask(spot);
    asked.set(key, answer);
    answer.catch(() => asked.delete(key));
  }
  return asked.get(key)!;
}

async function ask(spot: Spot): Promise<string | null> {
  if (inSwitzerland(spot)) {
    const name = readSwissName(await getJson(swissNamesUrl(spot), SERVICE), spot);
    if (name) return name;
  }
  return (
    readNearestName(await askOsm(osmKindUrl('natural=peak', spot, FAR), SERVICE), spot, FAR) ??
    readNearestName(await askOsm(osmKindUrl('tourism=alpine_hut', spot, NEAR), SERVICE), spot, NEAR) ??
    readTown(await askOsm(osmTownUrl(spot), SERVICE))
  );
}

/** What the first and the last point are called, or null if nothing is known. */
async function namesOf(id: string, points: Spot[]) {
  if (points.length === 0 || busy.has(id)) return null;
  busy.add(id);
  try {
    const [from, to] = [points[0], points[points.length - 1]];
    const start = await nameOf(from);
    const end = distance(from, to) <= NEAR ? start : await nameOf(to);
    return start || end ? { start, end } : null;
  } finally {
    busy.delete(id);
  }
}

/** The name to save a planned route with. A name that the app gave starts over if the start or the end has moved. */
export function nameToSave(old: Route | null, waypoints: LngLat[]): string {
  if (!old) return unnamed(Date.now(), 'Route');
  const ends = (points: LngLat[]) => JSON.stringify([points[0], points[points.length - 1]]);
  const moved = !old.waypoints || ends(old.waypoints) !== ends(waypoints);
  return moved && store.getSetting(given(old.id)) === old.name ? unnamed(old.createdAt, 'Route') : old.name;
}

/** Looks up what the start and the end of a new route are called. Without a connection, the next visit of its page tries again. */
export async function nameRoute(id: string) {
  const route = store.getRoute(id);
  if (!route || !isUnnamed(route.name)) return;
  const found = await namesOf(id, route.waypoints?.map(([lng, lat]) => ({ lat, lng })) ?? route.points);
  // Read again, since the name may have been typed in the meantime.
  const current = store.getRoute(id);
  if (!found || !current || !isUnnamed(current.name)) return;
  const name = tripName(current.createdAt, found.start, found.end);
  store.saveRoute({ ...current, name });
  store.setSetting(given(id), name);
}

/** The same for a finished hike. While recording, this would only wake the mobile radio. */
export async function nameHike(id: string) {
  const hike = store.getHike(id);
  if (hike?.status !== 'finished' || !isUnnamed(hike.name)) return;
  const found = await namesOf(id, store.hikePoints(id));
  const current = store.getHike(id);
  if (found && current && isUnnamed(current.name)) {
    store.saveHikeText(id, tripName(current.startedAt, found.start, found.end), current.note);
  }
}
