import { measure, type Measured } from '../lib/days';
import { densify } from '../lib/geo';
import { addHeights, decodeTile, type HeightTile } from '../lib/terrain';
import type { Pt } from '../lib/types';

/**
 * Mapterhorn puts together the best free height models: mostly laser surveys of each country, without trees and houses. Along ten trails in Switzerland,
 * it was within 2 m of the official heights. The Terrain Tiles on AWS that were used before were 8 to 20 m off, which made
 * climbs 12 % too high on average, and 60 % in the worst case. It allows keeping the tiles, and wants no key. https://mapterhorn.com/faq
 */
const TILES = 'https://tiles.mapterhorn.com';
/** For Route.heights. */
export const HEIGHTS = 1;

/** Each one takes 1 MB. */
const READY = 24;
const cache = new Map<string, Promise<HeightTile>>();

function loadTile(z: number, x: number, y: number): Promise<HeightTile> {
  const key = `${z}/${x}/${y}`;
  let tile = cache.get(key);
  if (!tile) {
    tile = fetchTile(key);
    if (cache.size >= READY) cache.delete(cache.keys().next().value!);
    cache.set(key, tile);
    tile.catch(() => cache.delete(key));
  }
  return tile;
}

async function fetchTile(key: string): Promise<HeightTile> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  try {
    const res = await fetch(`${TILES}/${key}.webp`, { signal: abort.signal });
    if (!res.ok) throw new Error(`Height data: HTTP ${res.status}`);
    return await decodeTile(new Uint8Array(await res.arrayBuffer()));
  } finally {
    clearTimeout(timer);
  }
}

/** The heights of the ground at these points. Throws when height data cannot be loaded, for example offline. */
export const groundHeights = async (points: Pt[]) => (await addHeights(points, loadTile)).map((p) => p.ele!);

/** Throws when height data cannot be loaded, for example offline. */
export async function measureWithHeights(days: Pt[][]): Promise<Measured> {
  const withHeights: Pt[][] = [];
  // Day by day, so that long tours keep the same detail as day trips.
  for (const day of days) withHeights.push(await addHeights(densify(day), loadTile));
  return measure(withHeights, HEIGHTS);
}
