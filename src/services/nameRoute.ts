import { store } from '../data';
import { distance } from '../lib/geo';
import { osmKindUrl, osmTownUrl, readNearestName, readTown, type Spot } from '../lib/osmSearch';
import { isUnnamed, readSwissName, routeName, swissNamesUrl } from '../lib/routeNames';
import { inSwitzerland } from '../lib/transit';
import type { LngLat, Route } from '../lib/types';
import { APP_NAME, getJson } from './request';

const NEAR = 150; // m
const FAR = 300; // m, for summits
const SERVICE = 'The search for names';
const busy = new Set<string>();
/** Remembers which name the app gave, so that it never replaces one that was typed. */
const given = (id: string) => `givenName/${id}`;

const ends = (points: LngLat[]) => [points[0], points[points.length - 1]].map(([lng, lat]): Spot => ({ lat, lng }));

async function nameOf(spot: Spot): Promise<string | null> {
  const [place] = store.places().map((p) => ({ name: p.name.trim(), far: distance(p, spot) }))
    .filter((p) => p.name && p.far <= NEAR).sort((a, b) => a.far - b.far);
  if (place) return place.name;
  if (inSwitzerland(spot)) {
    const name = readSwissName(await getJson(swissNamesUrl(spot), SERVICE), spot);
    if (name) return name;
  }
  return (
    readNearestName(await askOsm(osmKindUrl('natural=peak', spot, FAR)), spot, FAR) ??
    readNearestName(await askOsm(osmKindUrl('tourism=alpine_hut', spot, NEAR)), spot, NEAR) ??
    readTown(await askOsm(osmTownUrl(spot)))
  );
}

/** OpenStreetMap allows one question a second. */
let pause: Promise<unknown> = Promise.resolve();
async function askOsm(url: string) {
  const turn = pause;
  pause = turn.then(() => new Promise((ok) => setTimeout(ok, 1100)));
  await turn;
  return getJson(url, SERVICE, APP_NAME);
}

/** The name to save a planned route with. A name that the app gave starts over if the start or the end has moved. */
export function nameToSave(old: Route | null, waypoints: LngLat[]): string {
  if (!old) return routeName(Date.now(), null, null);
  const moved = !old.waypoints || JSON.stringify(ends(old.waypoints)) !== JSON.stringify(ends(waypoints));
  return moved && store.getSetting(given(old.id)) === old.name ? routeName(old.createdAt, null, null) : old.name;
}

/** Looks up what the start and the end of a new route are called. Without a connection, the next visit of its page tries again. */
export async function nameRoute(id: string) {
  const route = store.getRoute(id);
  if (!route || !isUnnamed(route.name) || route.points.length < 2 || busy.has(id)) return;
  busy.add(id);
  try {
    const [from, to] = ends(route.waypoints ?? route.points.map((p): LngLat => [p.lng, p.lat]));
    const start = await nameOf(from);
    const end = distance(from, to) <= NEAR ? start : await nameOf(to);
    // Read again, since the name may have been typed in the meantime.
    const current = store.getRoute(id);
    if (!current || !isUnnamed(current.name) || (!start && !end)) return;
    const name = routeName(current.createdAt, start, end);
    store.saveRoute({ ...current, name });
    store.setSetting(given(id), name);
  } finally {
    busy.delete(id);
  }
}
