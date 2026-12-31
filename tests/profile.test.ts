import { expect, test } from 'vitest';
import { marksOf, placeLabels, profileOf, shapesOf, withRoom } from '../src/lib/profile';
import type { Ground, Pt } from '../src/lib/types';

/** 100 m apart from each other, towards the north. */
const way = (heights: (number | null)[], grounds: (Ground | undefined)[] = []): Pt[] =>
  heights.map((ele, i) => ({ lat: 47 + (i * 100) / 111_195, lng: 8, ele, ...(grounds[i] && { way: { ground: grounds[i], type: 'trail' as const } }) }));

test('heights come in even steps, and the highest one is the real one', () => {
  const p = profileOf(way([1000, 1010, 1100, 1020, 1000]), 2)!;
  expect(p.total).toBeCloseTo(400, 0);
  expect(p.heights.map(Math.round)).toEqual([1000, 1100, 1000]);
  const coarse = profileOf(way([1000, 1100, 1000, 990, 1000]), 2)!;
  expect(coarse.heights.map(Math.round)).toEqual([1000, 1000, 1000]);
  expect(coarse.highest.height).toBe(1100);
  expect(coarse.highest.at).toBeCloseTo(0.25);
  expect(coarse.lowest.height).toBe(990);
});

test('missing heights lie between those around them, and without any there are none', () => {
  expect(profileOf(way([1000, null, null, 1030]), 3)!.heights.map(Math.round)).toEqual([1000, 1010, 1020, 1030]);
  expect(profileOf(way([null, null, 500, 600]), 3)!.heights.map(Math.round)).toEqual([500, 500, 500, 600]);
  expect(profileOf(way([null, null, null]), 4)).toMatchObject({ heights: [], grounds: null });
  expect(profileOf(way([1000]), 4)).toBeNull();
  expect(profileOf([], 4)).toBeNull();
});

test('each step has the ground it leads over, and one color is one shape', () => {
  const p = profileOf(way([0, 0, 0, 0, 0], [undefined, 'path', 'gravel', 'path', undefined]), 4)!;
  expect(p.grounds).toEqual(['path', 'gravel', 'path', 'unknown']);
  const shapes = shapesOf(p, (s) => s * 100, () => 5, 10);
  expect(shapes.map((s) => s.ground)).toEqual(['path', 'gravel', 'unknown']);
  expect(shapes[0].line).toBe('M0.0,5.0L25.0,5.0M50.0,5.0L75.0,5.0');
  expect(shapes[1].area).toBe('M25.0,10L25.0,5.0L50.0,5.0L50.0,10Z');
  expect(shapesOf({ heights: [1, 2, 3], grounds: null }, (s) => s, (h) => h, 0)).toHaveLength(1);
});

test('the tapped points are found on the line, also twice in a loop', () => {
  const points = way([0, 0, 0, 0, 0]);
  const loop = [...points, ...points.slice(0, 4).reverse()];
  const at = (i: number): [number, number] => [points[i].lng, points[i].lat];
  expect(marksOf([at(0), at(2), at(4), at(0)], loop).map((m) => m?.toFixed(2))).toEqual(['0.00', '0.25', '0.50', '1.00']);
  expect(marksOf([at(0), [9, 47], at(4)], points)).toEqual([0, null, 1]);
});

test('names only stand where there is room for them', () => {
  expect(withRoom([0, 0.1, 0.5, 0.55, 0.95, 1], 0.25)).toEqual([0, 2, 5]);
  // The end of a day comes first.
  expect(withRoom([0, 0.1, 0.5, 0.55, 0.95, 1], 0.25, [3])).toEqual([0, 3, 5]);
  expect(withRoom([null, 0.2, null, 0.9], 0.25)).toEqual([1, 3]);
  expect(withRoom([], 0.25)).toEqual([]);
});

test('names below the profile never overlap', () => {
  const at = (...labels: [number, string][]) => placeLabels(labels.map(([a, text]) => ({ at: a, text })), 338);
  expect(at([0, 'First'], [0.55, 'Bachalpsee'], [1, 'Faulhorn']).map((l) => l.text)).toEqual(['First', 'Bachalpsee', 'Faulhorn']);
  expect(at([0, 'First'], [0.1, 'Bachalpsee'], [1, 'Faulhorn']).map((l) => l.text)).toEqual(['First', 'Faulhorn']);
  expect(at([0, 'First'], [0.5, ''], [1, 'Faulhorn'])).toHaveLength(2);
  // Not right in the middle, because the first one is long.
  const beside = at([0, 'Grindelwald'], [0.3, 'Bachalpsee'], [1, 'Faulhorn'])[1];
  expect(beside.text).toBe('Bachalpsee');
  expect(beside.left).toBeGreaterThan(85);
  expect(beside.left).toBeLessThan(0.3 * 338);
  const long = at([0, 'a'.repeat(60)], [1, 'b'.repeat(60)]);
  expect(long[0].width + long[1].width).toBeLessThan(338);
  const one = at([0, 'a'.repeat(40)], [1, 'End']);
  expect(one[0].width).toBeGreaterThan(200);
  expect(one[0].width).toBeLessThan(one[1].left);
  expect(at()).toEqual([]);
});
