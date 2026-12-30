import { store } from '../data';
import { dayPoints } from '../lib/days';
import { groundHeights, HEIGHTS, measureWithHeights } from './heights';

const busy = new Set<string>();
/** Not twice at the same time. Without a connection, the next visit of the page tries again. */
async function once(id: string, work: () => Promise<void>) {
  if (busy.has(id)) return;
  busy.add(id);
  try {
    await work();
  } finally {
    busy.delete(id);
  }
}

/**
 * GPS knows the height only roughly, and jumps. So a finished hike gets the heights of the ground, the same as a planned route. Not while recording,
 * because that would wake the mobile radio.
 */
export const levelHike = (id: string) =>
  once(id, async () => {
    const hike = store.getHike(id);
    if (hike?.status !== 'finished' || hike.ground === 2) return;
    const points = store.hikePoints(id);
    if (points.length > 1) store.setGround(id, await groundHeights(points));
  });

/** Older routes have heights that were less exact, and those saved without a connection have none. */
export const levelRoute = (id: string) =>
  once(id, async () => {
    const route = store.routesWithout(HEIGHTS).includes(id) && store.getRoute(id);
    if (!route) return;
    const measured = await measureWithHeights(dayPoints(route.points, route.days));
    // Read again, since it may have been changed in the meantime.
    const current = store.getRoute(id);
    if (current && current.points.length === route.points.length && current.distance === route.distance) store.saveRoute({ ...current, ...measured });
  });

/** One after the other. */
export async function levelHikes() {
  for (const { id, ground } of store.hikes()) if (ground !== 2) await levelHike(id);
}
export async function levelRoutes() {
  for (const id of store.routesWithout(HEIGHTS)) await levelRoute(id);
}
