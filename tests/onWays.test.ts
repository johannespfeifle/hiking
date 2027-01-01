import { expect, test, vi } from 'vitest';
import { deflateSync } from 'fflate';
import { onWays } from '../src/lib/onWays';
import { squareBox } from '../src/lib/tiles';
import { readSquare } from '../src/lib/trails';

const [X, Y] = [1075, 720];
const [west, south] = squareBox(`${X}/${Y}`, 11);
const M = 111_195;
const [lat0, lng0] = [south + 0.05, west + 0.08];
const EAST = M * Math.cos((lat0 * Math.PI) / 180);
type Spot = [east: number, north: number];
const at = ([x, y]: Spot, accuracy = 12) => ({ lat: lat0 + y / M, lng: lng0 + x / EAST, accuracy });
const metres = (p: { lat: number; lng: number }): Spot => [(p.lng - lng0) * EAST, (p.lat - lat0) * M];

/** A square with these ways, in the format of scripts/trails. Each has only its two ends, and none is connected with another one. */
function squareOf(ways: { from: Spot; to: Spot; tags?: string }[]) {
  const bytes: number[] = [];
  const number = (n: number) => {
    for (; n > 127; n = Math.floor(n / 128)) bytes.push((n & 127) | 128);
    bytes.push(n);
  };
  const signed = (n: number) => number(n < 0 ? -n * 2 - 1 : n * 2);
  number(1);
  number(ways.length);
  for (const { tags = 'highway=path' } of ways) {
    number(100);
    number(tags.length);
    bytes.push(...[...tags].map((c) => c.charCodeAt(0)));
  }
  number(ways.length * 2);
  number(ways.length);
  const unit = (p: Spot) => [Math.round(at(p).lng * 1e5), Math.round(at(p).lat * 1e5)];
  let [x, y] = [0, 0];
  ways.forEach(({ from, to }, i) => {
    const [a, b] = [unit(from), unit(to)];
    signed(a[0] - x);
    signed(a[1] - y);
    [x, y] = a;
    [i, 1, 0, i, 0].forEach(number); // its piece, one way from here, to a new end, of this kind, with no points between
    signed(b[0] - a[0]);
    signed(b[1] - a[1]);
    number(0); // no way from the other end
  });
  return readSquare(deflateSync(new Uint8Array(bytes)), X, Y);
}
const load = (square: ReturnType<typeof squareOf>) => async (x: number, y: number) => (x === X && y === Y ? square : null);
/** A walk to the east, so many metres beside the way. */
const walk = (beside: (metre: number) => number, accuracy = 12) => Array.from({ length: 60 }, (_, i) => at([i * 5, beside(i * 5)], accuracy));
const WAY = { from: [-50, 0] as Spot, to: [400, 0] as Spot };
const far = (points: { lat: number; lng: number }[]) => Math.max(...points.map((p) => Math.abs(metres(p)[1])));

test('with a weak signal, the line comes closer to the way, but never by more than 3 m', async () => {
  const line = await onWays(walk(() => 7), load(squareOf([WAY])));
  expect(line).toHaveLength(60);
  expect(far(line)).toBeCloseTo(4, 1);
  expect(far(await onWays(walk(() => 2), load(squareOf([WAY]))))).toBeLessThan(1);
  // Along the way, nobody knows better than GPS.
  line.forEach((p, i) => expect(metres(p)[0]).toBeCloseTo(i * 5, 0));
});

test('with a good signal, only GPS counts', async () => {
  expect(far(await onWays(walk(() => 3, 5), load(squareOf([WAY]))))).toBeCloseTo(3, 5);
  // And there is no step where it gets weaker.
  expect(far(await onWays(walk(() => 3, 6), load(squareOf([WAY]))))).toBeGreaterThan(2.4);
});

test('who leaves the way, crosses one or is where the map has none stays where GPS says', async () => {
  const meadow = walk((m) => 30 + m / 10);
  const crossing = { from: [150, -200] as Spot, to: [150, 200] as Spot };
  const line = await onWays(meadow, load(squareOf([WAY, crossing])));
  line.forEach((p, i) => {
    expect(Math.hypot(metres(p)[0] - i * 5, metres(p)[1] - (30 + i / 2))).toBeLessThan(0.7);
  });
  expect(await onWays(meadow, async () => null)).toBe(meadow);
  expect(await onWays(meadow.slice(0, 2), load(squareOf([WAY])))).toHaveLength(2);
});

test('of two ways side by side, it stays on the one it came from', async () => {
  // After 150 m, GPS is nearer to the other one for a while, but nobody can get there.
  const other = { from: [-50, 16] as Spot, to: [400, 16] as Spot };
  const line = await onWays(walk((m) => (m > 150 && m < 220 ? 9 : 1)), load(squareOf([WAY, other])));
  expect(far(line)).toBeLessThan(6.5);
});

test('streets are wide, so they count less than trails', async () => {
  const street = await onWays(walk(() => 3), load(squareOf([{ ...WAY, tags: 'highway=residential surface=asphalt' }])));
  const trail = await onWays(walk(() => 3), load(squareOf([WAY])));
  expect(far(street)).toBeGreaterThan(far(trail) + 0.5);
});

test('without a connection it fails, so that it can be tried again', async () => {
  await expect(onWays(walk(() => 1), vi.fn().mockRejectedValue(new Error('offline')))).rejects.toThrow('offline');
});
