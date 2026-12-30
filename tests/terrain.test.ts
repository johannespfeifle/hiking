import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { addHeights, decodeTile } from '../src/lib/terrain';

// A real tile of mapterhorn.com. It covers the Zugspitze (2962 m).
const file = readFileSync(new URL('./mapterhorn-12-2172-1433.webp', import.meta.url));
const tile = await decodeTile(file);

test('reads plausible heights from a real tile', async () => {
  const asked: string[] = [];
  const [summit] = await addHeights([{ lat: 47.4211, lng: 10.9853, ele: null }], async (z, x, y) => {
    asked.push(`${z}/${x}/${y}`);
    return tile;
  });
  expect(asked).toEqual(['12/2172/1433']);
  expect(summit.ele).toBeGreaterThan(2850);
  expect(summit.ele).toBeLessThan(2970);
});

test('long routes use coarser tiles instead of many requests', async () => {
  let count = 0;
  const points = Array.from({ length: 500 }, (_, i) => ({ lat: 40 + i / 50, lng: i / 25, ele: null }));
  await addHeights(points, async () => (count++, tile));
  expect(count).toBeLessThanOrEqual(24);
});

test('rejects other and broken files', async () => {
  await expect(decodeTile(new Uint8Array(100))).rejects.toThrow('Not a WebP');
  await expect(decodeTile(file.subarray(0, 50_000))).rejects.toThrow('Broken');
});

test('every pixel is read exactly', () => {
  // The same as Google's own decoder gives.
  const rgb = new Uint8Array(tile.argb.length * 3);
  tile.argb.forEach((v, i) => rgb.set([v >>> 16, v >>> 8, v], i * 3));
  expect(tile.width).toBe(512);
  expect(createHash('md5').update(rgb).digest('hex')).toBe('f842c9d3e5ec1cbcf03e002270380eb1');
});
