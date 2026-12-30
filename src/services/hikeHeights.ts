import { store } from '../data';
import { groundHeights } from './heights';

const busy = new Set<string>();

/**
 * Heights measured by GPS jump, and every jump would count as a climb. So a finished hike gets the heights of the ground, the same as a planned
 * route. Not while recording, because that would wake the mobile radio. Without a connection, the next visit of the page tries again.
 */
export async function levelHike(id: string) {
  const hike = store.getHike(id);
  if (hike?.status !== 'finished' || hike.ground || busy.has(id)) return;
  const points = store.hikePoints(id);
  if (points.length < 2) return;
  busy.add(id);
  try {
    store.setGround(id, await groundHeights(points));
  } finally {
    busy.delete(id);
  }
}

/** All hikes that still have the heights of GPS, one after the other. */
export async function levelHikes() {
  for (const { id, ground } of store.hikes()) if (!ground) await levelHike(id);
}
