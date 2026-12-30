// Adds to each trail file how many metres every way goes up and down: node scripts/trails/climbs.mjs <files> <heights> <result>
// The files are those of TrailTiles.java, 11/x/y.bin. The heights come from Mapterhorn, one tile for each square, and stay in the second folder.
import { mkdirSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, workerData } from 'node:worker_threads';

registerHooks({
  resolve: (name, context, next) => next(/^\.\.?\/[^.]+$/.test(name) ? `${name}.ts` : name, context),
});
const { deflateSync, inflateSync } = await import('fflate');
const { readSquare, TRAIL_ZOOM } = await import('../../src/lib/trails.ts');
const { decodeTile, heightAt, locate } = await import('../../src/lib/terrain.ts');

const [from, heights, to] = process.argv.slice(2);
const UNIT = 1e5;
const STEP = 25; // metres between two heights
const BUMP = 3; // metres that do not count between the ends of a way

async function load(x, y) {
  const file = `${heights}/${x}-${y}.webp`;
  if (!existsSync(file)) {
    for (let i = 0; ; i++) {
      try {
        const res = await fetch(`https://tiles.mapterhorn.com/${TRAIL_ZOOM}/${x}/${y}.webp`, { headers: { 'User-Agent': 'HikingApp/1.0' } });
        if (res.status !== 404 && !res.ok) throw new Error(`HTTP ${res.status}`);
        writeFileSync(file, res.ok ? new Uint8Array(await res.arrayBuffer()) : '');
        break;
      } catch (e) {
        if (i === 4) throw e;
        await new Promise((ok) => setTimeout(ok, 2000 * (i + 1)));
      }
    }
  }
  const data = readFileSync(file);
  return data.length ? decodeTile(new Uint8Array(data)) : null; // Nothing but sea.
}

async function climbs(x, y, tileAt) {
  const packed = new Uint8Array(readFileSync(`${from}/${TRAIL_ZOOM}/${x}/${y}.bin`));
  const s = readSquare(packed, x, y);
  const out = [];
  const number = (v) => {
    for (; v > 127; v >>>= 7) out.push((v & 127) | 128);
    out.push(v);
  };
  /** Ways that leave the square need the heights of the next one. They are read there from the same tile, so both files say the same. */
  const need = new Map();
  const spots = [];
  const starts = [0];
  for (let e = 0; e < s.edges; e++) {
    for (let i = s.shape[e]; i < s.shape[e + 1]; i++) {
      const last = i === s.shape[e + 1] - 1;
      const metres = last ? 0 : Math.hypot((s.px[i + 1] - s.px[i]) * s.east, (s.py[i + 1] - s.py[i]) * 1.1132);
      const n = Math.max(1, Math.ceil(metres / STEP));
      for (let k = 0; k < (last ? 1 : n); k++) {
        const at = (v) => (last ? v[i] : v[i] + ((v[i + 1] - v[i]) * k) / n) / UNIT;
        const p = locate({ lng: at(s.px), lat: at(s.py) }, TRAIL_ZOOM);
        spots.push(p);
        need.set(`${p.tx}/${p.ty}`, [p.tx, p.ty]);
      }
    }
    starts.push(spots.length);
  }
  const tiles = new Map();
  for (const [key, [tx, ty]] of need) tiles.set(key, await tileAt(tx, ty));
  const height = ({ tx, ty, fx, fy }) => {
    const t = tiles.get(`${tx}/${ty}`);
    return t ? heightAt(t, fx * t.width, fy * t.width) : 0;
  };
  for (let e = 0; e < s.edges; e++) {
    let [up, down] = [0, 0];
    const h = spots.slice(starts[e], starts[e + 1]).map(height);
    let at = h[0];
    for (const v of h) {
      if (Math.abs(v - at) < BUMP) continue;
      if (v > at) up += v - at;
      else down += at - v;
      at = v;
    }
    // Rounded at the crossings, so that many short ways after each other add up to the right climb.
    const net = Math.round(h[h.length - 1]) - Math.round(h[0]);
    const both = Math.round(Math.min(up, down));
    number(both + Math.max(0, net));
    number(both + Math.max(0, -net));
  }
  const old = inflateSync(packed).subarray(0, s.climbs);
  const data = new Uint8Array(old.length + out.length);
  data.set(old);
  data.set(out, old.length);
  mkdirSync(`${to}/${TRAIL_ZOOM}/${x}`, { recursive: true });
  writeFileSync(`${to}/${TRAIL_ZOOM}/${x}/${y}.bin`, deflateSync(data, { level: 9 }));
}

const columns = readdirSync(`${from}/${TRAIL_ZOOM}`).map(Number).sort((a, b) => a - b);
if (isMainThread) {
  mkdirSync(heights, { recursive: true });
  const n = availableParallelism();
  await Promise.all(Array.from({ length: n }, (_, i) => new Promise((ok, no) => {
    new Worker(new URL(import.meta.url), { argv: process.argv.slice(2), workerData: [i, n] }).on('error', no).on('exit', (code) => (code ? no(new Error(`Worker: ${code}`)) : ok()));
  })));
} else {
  // Neighbouring columns stay together, because they share tiles.
  const [i, n] = workerData;
  const mine = columns.slice(Math.round((i * columns.length) / n), Math.round(((i + 1) * columns.length) / n));
  const kept = new Map();
  const tileAt = (x, y) => {
    const key = `${x}/${y}`;
    if (!kept.has(key)) kept.set(key, load(x, y));
    return kept.get(key);
  };
  for (const x of mine) {
    for (const key of kept.keys()) if (Number(key.split('/')[0]) < x - 1) kept.delete(key);
    for (const file of readdirSync(`${from}/${TRAIL_ZOOM}/${x}`)) {
      const y = parseInt(file, 10);
      if (!existsSync(`${to}/${TRAIL_ZOOM}/${x}/${y}.bin`)) await climbs(x, y, tileAt);
    }
    console.log(x);
  }
}
