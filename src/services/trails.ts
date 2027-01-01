import Constants from 'expo-constants';
import { readSquare, squaresAround, TRAIL_ZOOM, type Square } from '../lib/trails';
import type { LngLat, Sport } from '../lib/types';
import { dropSquare, keepSquare, keptSquare } from './trailFiles';

/** The address of the squares that scripts/trails made, from app.config.js, or nothing if there are none. */
const trailFiles: string = Constants.expoConfig?.extra?.trailFiles ?? '';

const TIMEOUT = 10000;
/** Squares that stay ready to use. Each one takes about 1 MB. */
const READY = 40;
const ready = new Map<string, Promise<Square | null>>();

async function download(name: string, path: string): Promise<Uint8Array | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT);
  try {
    const res = await fetch(`${trailFiles}/${path}`, { signal: abort.signal });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Trails: HTTP ${res.status}`);
    const data = new Uint8Array(await res.arrayBuffer());
    keepSquare(name, data).catch((e) => console.warn('Trails not kept:', e));
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/** Bikes have squares of their own, because other ways suit them. Everybody on foot shares the rest. */
const folderOf = (sport: Sport) => (sport === 'ride' ? 'ride/' : '');

async function open(folder: string, x: number, y: number): Promise<Square | null> {
  const path = `${folder}${TRAIL_ZOOM}/${x}/${y}.bin`;
  const name = path.replaceAll('/', '-');
  const kept = await keptSquare(name).catch(() => null);
  if (kept) {
    try {
      const square = readSquare(kept.data, x, y);
      if (kept.old || !square.hasClimbs) download(name, path).catch(() => {});
      return square;
    } catch {
      // The app was closed while it wrote the file.
      dropSquare(name);
    }
  }
  // A long way needs a hundred of them, and one that fails would stop it all.
  const data = await download(name, path).catch(() => download(name, path));
  return data && readSquare(data, x, y);
}

/** A square of the network of trails, or null if there is none here. Throws without a connection, if it was never loaded before. */
export async function loadSquare(sport: Sport, x: number, y: number): Promise<Square | null> {
  if (!trailFiles) return null;
  const folder = folderOf(sport);
  const key = `${folder}${x}/${y}`;
  const square = ready.get(key) ?? open(folder, x, y);
  // The ones used last stay.
  ready.delete(key);
  ready.set(key, square);
  if (ready.size > READY) ready.delete(ready.keys().next().value!);
  square.catch(() => ready.get(key) === square && ready.delete(key));
  return square;
}

/** Loads what is needed around the first point while the person still thinks about the second one. */
export function prepareTrails(sport: Sport, at: LngLat) {
  for (const [x, y] of squaresAround(at, 2000)) loadSquare(sport, x, y).catch(() => {});
}
