import type { Pt } from './types';
import { decodeWebP, type Pixels } from './webp';

/** A picture whose colors are heights. */
export type HeightTile = Pixels;

export async function decodeTile(file: Uint8Array): Promise<HeightTile> {
  const tile = await decodeWebP(file);
  if (tile.width !== tile.height) throw new Error('Unexpected height tile format');
  return tile;
}

export function heightAt(tile: HeightTile, px: number, py: number): number {
  const max = tile.width - 1;
  // Terrarium: red and green are whole metres, blue is what comes after the point.
  const read = (x: number, y: number) =>
    (tile.argb[Math.min(max, Math.max(0, y)) * tile.width + Math.min(max, Math.max(0, x))] & 0xffffff) / 256 - 32768;
  const x = px - 0.5;
  const y = py - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  return (
    (read(x0, y0) * (1 - fx) + read(x0 + 1, y0) * fx) * (1 - fy) +
    (read(x0, y0 + 1) * (1 - fx) + read(x0 + 1, y0 + 1) * fx) * fy
  );
}

export function locate(p: { lat: number; lng: number }, zoom: number) {
  const n = 2 ** zoom;
  const lat = (Math.max(-85, Math.min(85, p.lat)) * Math.PI) / 180;
  const x = ((((p.lng + 180) / 360) % 1) + 1) % 1 * n;
  const y = ((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * n;
  return { tx: Math.floor(x), ty: Math.floor(y), fx: x - Math.floor(x), fy: y - Math.floor(y) };
}

/** One height every 13 m in the Alps. More detail changes the climb of a hike by less than 1 %. */
const MAX_ZOOM = 12;
const MAX_TILES = 24;

/** Fills in heights. Only map tile numbers go to the server, never the route itself. */
export async function addHeights(
  points: Pt[],
  loadTile: (z: number, x: number, y: number) => Promise<HeightTile>,
): Promise<Pt[]> {
  let zoom = MAX_ZOOM + 1;
  let spots: ReturnType<typeof locate>[];
  let keys: Set<string>;
  do {
    zoom--;
    const z = zoom;
    spots = points.map((p) => locate(p, z));
    keys = new Set(spots.map((s) => `${s.tx}/${s.ty}`));
  } while (keys.size > MAX_TILES && zoom > 0);

  const tiles = new Map<string, HeightTile>();
  await Promise.all(
    [...keys].map(async (key) => {
      const [x, y] = key.split('/').map(Number);
      tiles.set(key, await loadTile(zoom, x, y));
    }),
  );
  return points.map((p, i) => {
    const s = spots[i];
    const tile = tiles.get(`${s.tx}/${s.ty}`)!;
    return { ...p, ele: Math.round(heightAt(tile, s.fx * tile.width, s.fy * tile.width) * 10) / 10 };
  });
}
