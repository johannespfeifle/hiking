import { expect, test, vi } from 'vitest';
import { distance, type Fix } from '../src/lib/geo';

vi.mock('../src/data', async () => ({ store: (await import('./helpers')).testStore() }));
vi.mock('../src/services/heights', () => ({ HEIGHTS: 1, groundHeights: async (points: unknown[]) => points.map(() => 700), measureWithHeights: async () => ({}) }));
// Where the map has no ways.
vi.mock('../src/services/trails', () => ({ loadSquare: async () => null }));

const { store } = await import('../src/data');
const { levelHike } = await import('../src/services/level');

const M = 111195;
const EAST = M * Math.cos((47 * Math.PI) / 180);
const way = (x: number) => 20 * Math.sin(x / 80);

/** Walks 600 m to the east, or back from there, while GPS is so many metres too far to the north. */
const walk = (from: number, to: number, off: number, start: number): Fix[] =>
  Array.from({ length: 121 }, (_, i) => {
    const x = from + ((to - from) * i) / 120;
    const north = Math.cos(x / 80) / 4;
    const course = ((Math.atan2(Math.sign(to - from), Math.sign(to - from) * north) * 180) / Math.PI + 360) % 360;
    return { lat: 47 + (way(x) + off) / M, lng: 9 + x / EAST, ele: null, accuracy: 5, t: start + i * 4000, speed: 1.28, speedAccuracy: 0.3, course, courseAccuracy: 10 };
  });

test('a finished hike there and back has one line, and what GPS measured stays', async () => {
  const id = store.startHike('H', 0);
  const there = walk(0, 600, 3, 1000);
  store.addFixes(there);
  // A rest at the turning point.
  store.pauseHike(id, 500_000);
  store.resumeHike(id, 3_600_000);
  const back = walk(600, 0, -2, 3_601_000);
  store.addFixes(back);
  store.finishHike(id, 4_200_000);

  const apart = () => {
    const points = store.hikePoints(id);
    return points.slice(5, 115).map((p) => Math.min(...points.slice(121).map((other) => distance(p, other))));
  };
  const before = store.getHike(id)!;
  expect(Math.min(...apart())).toBeGreaterThan(3);
  await levelHike(id);
  // Their points are up to 2.5 m before or behind each other.
  expect(Math.max(...apart())).toBeLessThan(2.7);
  const line = store.hikePoints(id).map((p) => ({ x: (p.lng - 9) * EAST, off: (p.lat - 47) * M - way((p.lng - 9) * EAST) }));
  expect(Math.max(...line.filter(({ x }) => x > 40 && x < 560).map(({ off }) => Math.abs(off - 0.5)))).toBeLessThan(0.6);
  expect(store.hikePoints(id).map((p) => [p.segment, p.t])).toEqual([...there.map((f) => [0, f.t]), ...back.map((f) => [1, f.t])]);
  expect(store.measured(id)!.map(({ lat, lng }) => ({ lat, lng }))).toEqual([...there, ...back].map(({ lat, lng }) => ({ lat, lng })));
  const after = store.getHike(id)!;
  expect(after.ground).toBe(2);
  expect(Math.abs(after.distance - before.distance)).toBeLessThan(5);

  // Once is enough.
  const { updatedAt } = after;
  await levelHike(id);
  expect(store.getHike(id)!.updatedAt).toBe(updatedAt);
});
