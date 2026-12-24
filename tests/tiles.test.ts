import { expect, test } from 'vitest';
import { MANY_PINS, pinsNear, type Box } from '../src/lib/tiles';

test('with many places, only the ones near the view are drawn', () => {
  const row = Array.from({ length: MANY_PINS + 1 }, (_, i) => ({ id: i, lat: 47, lng: i }));
  const view: Box = [10, 46, 12, 48];
  const ids = (points: { id: number }[]) => points.map((p) => p.id);
  expect(ids(pinsNear(row, view, () => false))).toEqual([8, 9, 10, 11, 12, 13, 14]);
  expect(ids(pinsNear(row, view, (p) => p.id === 50))).toContain(50);
  expect(pinsNear(row, null, () => false)).toHaveLength(row.length);
  expect(pinsNear(row.slice(1), view, () => false)).toHaveLength(MANY_PINS);
});
