import photoAreas from '../../assets/photo-areas.json';
import areas from '../../assets/map-areas.json';
import { grow, nextAreas, touches } from './areas';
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

/** The services the map should ask from now on, as text. Null means all of them. */
export const nextServices = (now: string | null, box: Box, zoom: number): string | null =>
  zoom < FROM_ZOOM ? now : nextAreas(now, box, Object.keys(SERVICES), servicesIn);
