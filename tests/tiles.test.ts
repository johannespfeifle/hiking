import { expect, test } from 'vitest';
import { MANY_PINS, middleFor, nameSide, pinsNear, worldX, worldY, type Box } from '../src/lib/tiles';

test('with many places, only the ones near the view are drawn', () => {
  const row = Array.from({ length: MANY_PINS + 1 }, (_, i) => ({ id: i, lat: 47, lng: i }));
  const view: Box = [10, 46, 12, 48];
  const ids = (points: { id: number }[]) => points.map((p) => p.id);
  expect(ids(pinsNear(row, view, () => false))).toEqual([8, 9, 10, 11, 12, 13, 14]);
  expect(ids(pinsNear(row, view, (p) => p.id === 50))).toContain(50);
  expect(pinsNear(row, null, () => false)).toHaveLength(row.length);
  expect(pinsNear(row.slice(1), view, () => false)).toHaveLength(MANY_PINS);
});

test('the middle of the map leaves room for what lies over it', () => {
  const [lng, lat] = middleFor([8, 46.6], 14, [30, -120]);
  const size = 512 * 2 ** 14;
  expect((worldX(8) - worldX(lng)) * size).toBeCloseTo(30, 4);
  expect((worldY(46.6) - worldY(lat)) * size).toBeCloseTo(-120, 4);
});

test('the name of a place near an edge stays on the screen', () => {
  const screen = { width: 390, height: 844, top: 50 };
  const at = (x: number, y: number) => {
    const spot: [number, number] = [8, 46.6];
    return nameSide(spot, { center: middleFor(spot, 13, [x - 195, y - 422]), zoom: 13 }, screen);
  };
  expect(at(195, 400)).toBe('bottom');
  expect(at(30, 400)).toBe('bottom-left');
  expect(at(370, 400)).toBe('bottom-right');
  expect(at(195, 90)).toBe('top');
  expect(at(370, 90)).toBe('top-right');
});
