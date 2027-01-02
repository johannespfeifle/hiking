import { store } from '../data';
import { cleanLine } from '../lib/clean';
import { dayPoints } from '../lib/days';
import { segments } from '../lib/geo';
import { onWays } from '../lib/onWays';
import { sameWay } from '../lib/sameWay';
import type { TrackPoint } from '../lib/types';
import { groundHeights, HEIGHTS, measureWithHeights } from './heights';
import { loadSquare } from './trails';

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
 * The line of a recording. What was walked more than once was measured more than once, and the ways on the map are another measurement. It always starts
 * from what GPS measured, so doing it again changes nothing.
 */
async function finalLine(id: string, points: TrackPoint[]): Promise<TrackPoint[]> {
  const measured = store.measured(id);
  if (!measured) return points;
  const clean = segments(points).flatMap((part) => {
    const line = cleanLine(measured.filter((p) => p.segment === part[0].segment));
    return part.map((p, i) => ({ ...p, ...line[i] }));
  });
  // The whole hike at once, because whoever paused where they turned back has the way there and the way back in two segments.
  const together = await sameWay(clean);
  const line: TrackPoint[] = [];
  // Who rides is on the same ways here. Those that are only for bikes do not matter.
  for (const part of segments(together)) line.push(...(await onWays(part, (x, y) => loadSquare('hike', x, y))));
  // The map moved each direction on its own.
  return sameWay(line);
}

/**
 * GPS knows the height only roughly, and jumps. So a finished hike gets the heights of the ground, the same as a planned route. And where GPS was weak,
 * its line gets closer to the ways on the map. Not while recording, because that would wake the mobile radio.
 */
export const levelHike = (id: string) =>
  once(id, async () => {
    const hike = store.getHike(id);
    if (hike?.status !== 'finished' || hike.ground === 2) return;
    const points = store.hikePoints(id);
    if (points.length < 2) return;
    const line = await finalLine(id, points);
    store.setGround(id, await groundHeights(line), line === points ? undefined : line);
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
