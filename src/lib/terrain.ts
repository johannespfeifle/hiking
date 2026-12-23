import { unzlibSync } from 'fflate';
import type { Pt } from './types';

export interface HeightTile {
  size: number;
  rgb: Uint8Array;
}

/** Decodes the 8-bit RGB PNGs of the Terrarium height tiles. Not a general PNG reader. */
export function decodeTile(png: Uint8Array): HeightTile {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  if (png.length < 33 || view.getUint32(0) !== 0x89504e47) throw new Error('Not a PNG');
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width !== height || png[24] !== 8 || png[25] !== 2 || png[28] !== 0) {
    throw new Error('Unexpected height tile format');
  }

  const parts: Uint8Array[] = [];
  for (let at = 8; at + 8 <= png.length; ) {
    const length = view.getUint32(at);
    if (view.getUint32(at + 4) === 0x49444154) parts.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const packed = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    packed.set(p, offset);
    offset += p.length;
  }
  const data = unzlibSync(packed);

  const bpp = 3;
  const stride = width * bpp;
  if (data.length < (stride + 1) * height) throw new Error('Incomplete height tile');
  const rgb = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rgb[row + x - bpp] : 0;
      const b = y > 0 ? rgb[row - stride + x] : 0;
      const c = x >= bpp && y > 0 ? rgb[row - stride + x - bpp] : 0;
      let predicted = 0;
      if (filter === 1) predicted = a;
      else if (filter === 2) predicted = b;
      else if (filter === 3) predicted = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      rgb[row + x] = data[src + x] + predicted;
    }
  }
  return { size: width, rgb };
}

function heightAt(tile: HeightTile, px: number, py: number): number {
  const max = tile.size - 1;
  const read = (x: number, y: number) => {
    const i = (Math.min(max, Math.max(0, y)) * tile.size + Math.min(max, Math.max(0, x))) * 3;
    return tile.rgb[i] * 256 + tile.rgb[i + 1] + tile.rgb[i + 2] / 256 - 32768;
  };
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

function locate(p: { lat: number; lng: number }, zoom: number) {
  const n = 2 ** zoom;
  const lat = (Math.max(-85, Math.min(85, p.lat)) * Math.PI) / 180;
  const x = ((((p.lng + 180) / 360) % 1) + 1) % 1 * n;
  const y = ((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * n;
  return { tx: Math.floor(x), ty: Math.floor(y), fx: x - Math.floor(x), fy: y - Math.floor(y) };
}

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
    return { ...p, ele: heightAt(tile, s.fx * tile.size, s.fy * tile.size) };
  });
}
