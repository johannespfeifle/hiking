import type { Box } from './tiles';
import type { LngLat } from './types';

export function isInside(ring: number[][], [lng, lat]: LngLat): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[j];
    if (y1 > lat !== y2 > lat && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

const KM = 1 / 111.2;
export function grow([w, s, e, n]: Box, km: number): Box {
  const lat = km * KM;
  const lng = lat / Math.cos((((s + n) / 2) * Math.PI) / 180);
  return [w - lng, s - lat, e + lng, n + lat];
}

/** True if some part of the straight line from a to b lies in the box. */
function passes([ax, ay]: number[], [bx, by]: number[], [w, s, e, n]: Box): boolean {
  let from = 0;
  let to = 1;
  for (const [start, way, low, high] of [[ax, bx - ax, w, e], [ay, by - ay, s, n]]) {
    if (way === 0) {
      if (start < low || start > high) return false;
      continue;
    }
    const a = (low - start) / way;
    const b = (high - start) / way;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  return from <= to;
}
export const touches = (ring: number[][], box: Box) =>
  isInside(ring, [box[0], box[1]]) || ring.some((p, i) => passes(ring[i && i - 1], p, box));

/** In km. An area this close stays when another one is added, so that a hike along a border does not load the map again and again. */
const STAYS = 15;
/** One that is further away than this goes. */
const GOES = 50;

/**
 * The areas whose services the map should ask from now on, as text. Every other answer than `now` loads the whole map again, so it only
 * changes when an area comes into view or is far away.
 */
export function nextAreas(now: string | null, box: Box, all: readonly string[], areasIn: (box: Box) => string[]): string {
  const needed = areasIn(box);
  const known = now?.split(' ').filter(Boolean) ?? null;
  if (known && needed.every((s) => known.includes(s))) {
    const near = areasIn(grow(box, GOES));
    if (known.every((s) => near.includes(s))) return now!;
  }
  const close = known ? areasIn(grow(box, STAYS)) : [];
  return all.filter((s) => needed.includes(s) || (close.includes(s) && known!.includes(s))).join(' ');
}
