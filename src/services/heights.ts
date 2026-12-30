import { measure, type Measured } from '../lib/days';
import { addHeights, decodeTile, type HeightTile } from '../lib/terrain';
import type { Pt } from '../lib/types';

const cache = new Map<string, Promise<HeightTile>>();

function loadTile(z: number, x: number, y: number): Promise<HeightTile> {
  const key = `${z}/${x}/${y}`;
  let tile = cache.get(key);
  if (!tile) {
    tile = fetchTile(key);
    if (cache.size >= 64) cache.delete(cache.keys().next().value!);
    cache.set(key, tile);
    tile.catch(() => cache.delete(key));
  }
  return tile;
}

async function fetchTile(key: string): Promise<HeightTile> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  try {
    const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`, {
      signal: abort.signal,
    });
    if (!res.ok) throw new Error(`Height data: HTTP ${res.status}`);
    return decodeTile(new Uint8Array(await res.arrayBuffer()));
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
  for (const day of days) withHeights.push(await addHeights(day, loadTile));
  return measure(withHeights);
}
