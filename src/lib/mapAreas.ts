import photoAreas from '../../assets/photo-areas.json';
import areas from '../../assets/map-areas.json';
import { isInside } from './photos';
import { worldX, worldY, type Box } from './tiles';

// Our own map takes contour lines, rocks and more from the services of several countries. A service that has nothing at a place answers
// with an error, which the phone does not keep, so it would ask again and wake the mobile radio each time that place is shown.

/** In km, how far beyond the border a service still has something, with 3 km for the borders in the files, which are simplified. */
const SERVICES: Record<string, { rings: number[][][]; reach: number } | null> = {
  // Liechtenstein belongs to it too.
  swiss: { rings: photoAreas.swiss, reach: 11 },
  // swisstopo drew the rocks of the neighbouring mountains as well.
  swissRock: { rings: photoAreas.swiss, reach: 28 },
  german: { rings: areas.germany, reach: 8 },
  germanHeights: { rings: areas.germany, reach: 8 },
  austrianHeights: { rings: photoAreas.austria, reach: 6 },
  frenchHeights: { rings: photoAreas.france, reach: 12 },
  // Our own tiles, which have a list instead of a border.
  alps: null,
};
export const isLocal = (source: string) => source in SERVICES;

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
const touches = (ring: number[][], box: Box) =>
  isInside(ring, [box[0], box[1]]) || ring.some((p, i) => passes(ring[i && i - 1], p, box));

const OUR_ZOOM = 2 ** 12;
const ours: Record<string, number[]> = areas.ours;
function hasOurs([w, s, e, n]: Box): boolean {
  const [left, right] = [w, e].map((lng) => Math.floor(worldX(lng) * OUR_ZOOM));
  for (let y = Math.floor(worldY(n) * OUR_ZOOM); y <= Math.floor(worldY(s) * OUR_ZOOM); y++) {
    // The first and last column of each stretch of tiles.
    if (ours[y]?.some((from, i, row) => i % 2 === 0 && from <= right && row[i + 1] >= left)) return true;
  }
  return false;
}

/** The services that have something in this area. */
export const servicesIn = (box: Box): string[] =>
  Object.entries(SERVICES).filter(([, area]) => {
    if (!area) return hasOurs(box);
    const wide = grow(box, area.reach);
    return area.rings.some((ring) => touches(ring, wide));
  }).map(([name]) => name);

/** Further out, none of these services is on the map. */
const FROM_ZOOM = 12;
/** In km. A service this close stays when another one is added, so that a hike along a border does not load the map again and again. */
const STAYS = 15;
/** One that is further away than this goes. */
const GOES = 50;

/**
 * The services the map should ask from now on, as text. Every other answer than `now` loads the whole map again, so it only changes when a
 * country comes into view or is far away. Null means all of them.
 */
export function nextServices(now: string | null, box: Box, zoom: number): string | null {
  if (zoom < FROM_ZOOM) return now;
  const needed = servicesIn(box);
  const known = now?.split(' ').filter(Boolean) ?? null;
  if (known && needed.every((s) => known.includes(s))) {
    const near = servicesIn(grow(box, GOES));
    if (known.every((s) => near.includes(s))) return now;
  }
  const close = known ? servicesIn(grow(box, STAYS)) : [];
  return Object.keys(SERVICES).filter((s) => needed.includes(s) || (close.includes(s) && known!.includes(s))).join(' ');
}
