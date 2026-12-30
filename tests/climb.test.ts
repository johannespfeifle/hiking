import { expect, test } from 'vitest';
import { climbs, climbsAlong, smooth, withoutJumps } from '../src/lib/climb';

const total = (heights: number[], turn?: number) => {
  const { up, down } = climbs(heights, turn);
  return [up.at(-1), down.at(-1)];
};
const m = 1 / 111195; // one metre in degrees of latitude
const way = (...points: [number, number | null][]) => points.map(([at, ele]) => ({ lat: 47 + at * m, lng: 11, ele }));

test('small bumps are not climbs, real ones count in full', () => {
  expect(total(Array.from({ length: 500 }, (_, i) => 100 + (i % 2) * 4))).toEqual([0, 0]);
  expect(total([0, 50, 100, 60, 160])).toEqual([200, 40]);
  // From the lowest to the highest point, not only from where the climb was noticed. The 2 m at the start are less than a bump.
  expect(total([100, 98, 103, 101, 120, 118, 121, 90])).toEqual([23, 31]);
  expect(total([500])).toEqual([0, 0]);
  expect(total([])).toEqual([undefined, undefined]);
});

test('the sums never fall, and end with the total', () => {
  const heights = Array.from({ length: 300 }, (_, i) => 1000 + 60 * Math.sin(i / 20) + 3 * Math.sin(i * 1.7));
  const { up, down } = climbs(heights);
  for (let i = 1; i < heights.length; i++) {
    expect(up[i]).toBeGreaterThanOrEqual(up[i - 1]);
    expect(down[i]).toBeGreaterThanOrEqual(down[i - 1]);
  }
  expect(up.at(-1)! - down.at(-1)!).toBeCloseTo(heights.at(-1)! - heights[0], -1);
});

test('a height that jumps is not a climb', () => {
  const steady = Array.from({ length: 60 }, (_, i) => 1000 + i * 2);
  const jumps = steady.map((h, i) => (i % 15 === 7 ? h + 80 : h));
  expect(total(smooth(withoutJumps(jumps), 3), 10)[0]).toBeCloseTo(118, -1);
  expect(total(smooth(withoutJumps(jumps), 3), 10)[1]).toBe(0);
});

test('it makes no difference how far apart the points of a route are', () => {
  const far = climbsAlong(way([0, 500], [1000, 600], [2000, 550]))!;
  const close = climbsAlong(way(...Array.from({ length: 201 }, (_, i): [number, number] => [i * 10, i < 100 ? 500 + i : 600 - (i - 100) / 2])))!;
  expect(far.up.at(-1)).toBeCloseTo(100, -0.5);
  expect(close.up.at(-1)).toBeCloseTo(far.up.at(-1)!, 5);
  expect(close.down.at(-1)).toBeCloseTo(far.down.at(-1)!, 5);
  expect(far.up[1]).toBeCloseTo(100, -0.5);
  expect(far.down[1]).toBeLessThan(1);
});

test('missing heights are bridged, and without any there is no climb', () => {
  expect(climbsAlong(way([0, 500], [500, null], [1000, 600]))!.up.at(-1)).toBeCloseTo(100, 5);
  expect(climbsAlong(way([0, null], [500, 700]))).toBeNull();
  // The same place twice.
  expect(climbsAlong(way([0, 500], [0, 500], [300, 530], [300, 530]))!.up.at(-1)).toBeCloseTo(30, 5);
});
