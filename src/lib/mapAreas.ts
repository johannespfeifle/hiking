import photoAreas from '../../assets/photo-areas.json';
import areas from '../../assets/map-areas.json';
import official from '../../assets/official-areas.json';
import { grow, isInside, nextAreas, touches } from './areas';
import { worldX, worldY, type Box } from './tiles';
import type { LngLat } from './types';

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
/** Contour lines of the whole world, but only every 50 m. They stand in where no country has finer ones. */
export const WORLD_LINES = 'worldHeights';
/** Not asked everywhere, only where it has something or is needed. */
export const isLocal = (source: string) => source in SERVICES || source === WORLD_LINES;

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

// The borders of the official maps, because the others above are coarser and leave gaps between two countries.
const FINER = [
  official.swiss, official.austria, official.bavaria, official.badenWuerttemberg, official.germany, official.france,
  photoAreas.italy2022, photoAreas.italy2023, photoAreas.italy2024,
].flat();
const hasFiner = (at: LngLat) => FINER.some((ring) => isInside(ring, at));
/** In km. This far into a country with finer lines the others stay, so that a hike along the border does not load the map again and again. */
const STRIP = 5;

/** Both kinds at once would cross each other, so the middle of the map decides for all of it. */
function showsWorldLines(now: boolean, [w, s, e, n]: Box): boolean {
  const at: LngLat = [(w + e) / 2, (s + n) / 2];
  if (!hasFiner(at)) return true;
  const [left, low, right, high] = grow([...at, ...at], STRIP);
  return now && !([[left, at[1]], [right, at[1]], [at[0], low], [at[0], high]] as LngLat[]).every(hasFiner);
}

const STEPS = [0, 0.25, 0.5, 0.75, 1];
/** Whether a map of this area can show the lines of the whole world somewhere, to save them with it. */
export function needsWorldLines(box: Box): boolean {
  const [w, s, e, n] = grow(box, STRIP);
  return STEPS.some((a) => STEPS.some((b) => !hasFiner([w + a * (e - w), s + b * (n - s)])));
}

/** Further out, none of these services is on the map. */
const FROM_ZOOM = 12;

/** The services the map should ask from now on, as text. Null means all of them. */
export function nextServices(now: string | null, box: Box, zoom: number): string | null {
  if (zoom < FROM_ZOOM) return now;
  const asked = now?.split(' ') ?? [];
  const countries = nextAreas(now && asked.filter((s) => s !== WORLD_LINES).join(' '), box, Object.keys(SERVICES), servicesIn);
  return [countries, showsWorldLines(asked.includes(WORLD_LINES), box) ? WORLD_LINES : ''].filter(Boolean).join(' ');
}
