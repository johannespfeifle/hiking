import { expect, test } from 'vitest';
import { sameWay } from '../src/lib/sameWay';

const M = 111195;
const EAST = M * Math.cos((47 * Math.PI) / 180);
type Spot = [x: number, y: number];
/** What GPS says at these places, so many metres too far to the north. */
const gps = (spots: Spot[], off = 0, accuracy = 5, segment = 0) =>
  spots.map(([x, y]) => ({ lat: 47 + (y + off) / M, lng: 9 + x / EAST, accuracy, segment, t: 0, baro: null as number | null }));
const places = (track: { lat: number; lng: number }[]) => track.map((p): Spot => [(p.lng - 9) * EAST, (p.lat - 47) * M]);
/** A place every 3 m. */
const along = (from: number, to: number, north: (x: number) => number): Spot[] =>
  Array.from({ length: Math.round(Math.abs(to - from) / 3) + 1 }, (_, i) => from + Math.sign(to - from) * 3 * i).map((x) => [x, north(x)]);
const bends = (x: number) => 20 * Math.sin(x / 80);
/** How far north of the way each point of a line is. */
const beside = (track: { lat: number; lng: number }[], north = bends) => places(track).map(([x, y]) => y - north(x));
const apart = (track: { lat: number; lng: number }[], from: { lat: number; lng: number }[]) => {
  const before = places(from);
  return Math.max(...places(track).map(([x, y], i) => Math.hypot(x - before[i][0], y - before[i][1])));
};
const least = (numbers: number[]) => Math.min(...numbers);
const most = (numbers: number[]) => Math.max(...numbers);

test('the same way there and back becomes one line, in the middle of both', async () => {
  const track = [...gps(along(0, 600, bends), 3), ...gps(along(600, 0, bends), -2)];
  const line = await sameWay(track);
  expect(line).toHaveLength(track.length);
  // At the turning point, both are the same walk, and come together over some metres.
  const both = beside(line).filter((_, i) => Math.abs(places(track)[i][0] - 300) < 250);
  expect(least(both)).toBeGreaterThan(0.1);
  expect(most(both)).toBeLessThan(0.9);
  // Up to the start and the end of the hike, which were 5 m apart.
  expect(apart(line.slice(0, 1), line.slice(-1))).toBeLessThan(1.5);
  // Nothing else of a point changes.
  expect(line.map(({ lat, lng, ...rest }) => rest)).toEqual(track.map(({ lat, lng, ...rest }) => rest));
});

test('the more exact GPS was, the more it counts', async () => {
  const line = await sameWay([...gps(along(0, 600, bends), 4, 5), ...gps(along(600, 0, bends), -4, 15)]);
  const there = beside(line).slice(30, 150);
  expect(least(there)).toBeGreaterThan(2.7);
  expect(most(there)).toBeLessThan(3.6);
});

test('each round counts', async () => {
  // Five rounds of 377 m, while GPS is off by up to 3 m to the inside or the outside.
  const rounds = Array.from({ length: 600 }, (_, i) => [60 + 3 * Math.sin(i / 47), i / 19.1]).map(([r, angle]): Spot => [r * Math.cos(angle), r * Math.sin(angle)]);
  const wrong = (track: { lat: number; lng: number }[]) => most(places(track).map(([x, y]) => Math.abs(Math.hypot(x, y) - 60)));
  expect(wrong(gps(rounds))).toBeGreaterThan(2.9);
  expect(wrong(await sameWay(gps(rounds)))).toBeLessThan(1.3);
});

test('a pause at the turning point makes no difference', async () => {
  const track = [...gps(along(0, 600, bends), 3), ...gps(along(600, 0, bends), -2, 5, 1)];
  const both = beside(await sameWay(track)).filter((_, i) => Math.abs(places(track)[i][0] - 300) < 250);
  expect(least(both)).toBeGreaterThan(0.1);
  expect(most(both)).toBeLessThan(0.9);
});

test('a way that was walked once stays as it is, with its hairpins and crossings', async () => {
  const once = gps(along(0, 900, bends));
  expect(apart(await sameWay(once), once)).toBeLessThan(1e-6);
  // Legs of 60 m, 8 m above each other.
  const hairpins = gps(Array.from({ length: 10 }, (_, leg) => along(leg % 2 ? 60 : 0, leg % 2 ? 0 : 60, (x) => leg * 8 + (8 * (leg % 2 ? 60 - x : x)) / 60)).flat());
  expect(apart(await sameWay(hairpins), hairpins)).toBeLessThan(1e-6);
  const eight = gps(Array.from({ length: 300 }, (_, i): Spot => [150 * Math.sin(i / 47.7), 80 * Math.sin((2 * i) / 47.7)]));
  expect(apart(await sameWay(eight), eight)).toBeLessThan(0.1);
});

test('whoever goes back on the other side of the street stays there', async () => {
  const street = [...gps(along(0, 600, bends), 7), ...gps(along(600, 0, bends), -7)];
  expect(apart(await sameWay(street), street)).toBeLessThan(1e-6);
});

test('where the way back leads somewhere else, both lines part without a step', async () => {
  // The last 300 m are another way.
  const other = (x: number) => bends(x) + Math.max(0, 300 - x) * 0.5;
  const track = [...gps(along(0, 800, bends), 3), ...gps(along(800, 0, other), -2)];
  const line = await sameWay(track);
  const [before, after] = [places(track), places(line)];
  const moved = after.map(([x, y], i) => Math.hypot(x - before[i][0], y - before[i][1]));
  expect(most(moved.slice(1).map((m, i) => Math.abs(m - moved[i])))).toBeLessThan(0.8);
  // 30 m away from the fork, GPS can tell them apart, and each is where it was.
  expect(most(moved.filter((_, i) => before[i][0] < 240))).toBeLessThan(0.1);
  expect(most(beside(line).filter((_, i) => Math.abs(before[i][0] - 550) < 180))).toBeLessThan(0.9);
});

test('a guess is no measurement: without GPS for 90 m, the other line stays as it is there', async () => {
  const gap = along(0, 600, bends).filter(([x]) => x < 255 || x > 345);
  const track = [...gps(gap, 3), ...gps(along(600, 0, bends), -2)];
  const back = beside(await sameWay(track)).slice(gap.length).filter((_, i) => Math.abs(600 - 3 * i - 300) < 12);
  expect(most(back)).toBeLessThan(-1.5);
});

test('in a forest, the barometer tells the legs of a zigzag path apart', async () => {
  // Legs of 120 m, 6 m above each other on the map. The path rises by 12 %.
  const legs = Array.from({ length: 6 }, (_, leg) => along(leg % 2 ? 120 : 0, leg % 2 ? 0 : 120, () => leg * 6)).flat();
  const up = gps(legs, 0, 14).map((p, i) => ({ ...p, t: i * 3000, baro: 1000 + i * 0.36 }));
  expect(apart(await sameWay(up), up)).toBeLessThan(1e-6);
  // Without one, nobody could know that it is not the same way again and again.
  const blind = up.map((p) => ({ ...p, baro: null }));
  expect(apart(await sameWay(blind), blind)).toBeGreaterThan(2);
});

test('the weather changes the barometer, but not within minutes', async () => {
  const back = (minutes: number) => [
    ...gps(along(0, 600, bends), 3).map((p) => ({ ...p, baro: 1000 })),
    ...gps(along(600, 0, bends), -2).map((p) => ({ ...p, t: minutes * 60_000, baro: 1008 })),
  ];
  // Two hours later, 8 m are only the weather.
  const both = beside(await sameWay(back(120))).slice(20, 180);
  expect(least(both)).toBeGreaterThan(0.1);
  expect(most(both)).toBeLessThan(0.9);
  // Two minutes later, it is a path further up.
  expect(apart(await sameWay(back(2)), back(2))).toBeLessThan(1e-6);
});

test('where both times contradict each other, the line is in the middle', async () => {
  // On the way back, it is up to 12 m off for a while, and still says 5 m. Nobody can tell which one is right.
  const slips = (x: number) => bends(x) + 12 * Math.exp(-(((x - 300) / 20) ** 2));
  const line = await sameWay([...gps(along(0, 600, bends)), ...gps(along(600, 0, slips))]);
  expect(beside(line)[100]).toBeGreaterThan(4);
  expect(beside(line)[100]).toBeLessThan(7);
  // The ways on the map get no more weight there than anywhere else.
  expect(line.every((p) => p.accuracy === 5)).toBe(true);
});
