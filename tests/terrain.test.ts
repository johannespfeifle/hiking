import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { addHeights, decodeTile } from '../src/lib/terrain';

// Real tile from the Terrarium data set. It covers the Zugspitze (2962 m).
const tile = decodeTile(readFileSync(new URL('./terrarium-12-2172-1433.png', import.meta.url)));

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

test('rejects other files', () => {
  expect(() => decodeTile(new Uint8Array(100))).toThrow('Not a PNG');
});
