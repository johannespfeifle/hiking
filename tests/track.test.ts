import { expect, test } from 'vitest';
import { heightOf, readingAt } from '../src/lib/barometer';
import { bestHeights, hikeStats, lately, topSpeed } from '../src/lib/track';
import type { TrackPoint } from '../src/lib/types';

const m = 1 / 111195; // one metre in degrees of latitude
const at = (north: number, east: number) => ({ lat: 47 + north * m, lng: 11 + (east * m) / Math.cos((47 * Math.PI) / 180) });
/** The same numbers each time. */
function dice(seed: number) {
  const next = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  return () => Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next());
}
/** A walk with bends at 1 m/s, a point every 10 m, up 0.1 m for each metre. GPS is `error` m off, and its height three times as much. */
function hike(error: number, { n = 400, baro = false, segment = 0 } = {}) {
  const random = dice(7);
  let [north, east] = [0, 0];
  const truth: { lat: number; lng: number; ele: number }[] = [];
  const points = Array.from({ length: n }, (_, i): TrackPoint => {
    const turn = Math.sin(i / 9) * 1.2;
    north += 10 * Math.cos(turn);
    east += 10 * Math.sin(turn);
    truth.push({ ...at(north, east), ele: 1000 + i });
    return {
      id: i + 1, segment, t: i * 10_000, ...at(north + error * random(), east + error * random()), ele: 1000 + i + 3 * error * random(),
      accuracy: Math.max(4, error * 1.5), baro: baro ? 870 + i + random() * 0.2 + 8 * Math.sin(i / 200) : null,
    };
  });
  return { points, truth };
}

test('the barometer counts the climb, however bad GPS is', () => {
  const { points } = hike(8, { baro: true });
  expect(hikeStats(points).ascent / 399).toBeCloseTo(1, 1);
  expect(hikeStats(points).descent).toBe(0);
  const heights = bestHeights(points);
  // The barometer said 870 m at the start, and the weather changed on the way.
  const off = heights.map((h, i) => Math.abs(h! - 1000 - i));
  expect(Math.max(...off)).toBeLessThan(15);
  expect(off.reduce((a, b) => a + b, 0) / off.length).toBeLessThan(5);
});

test('with the heights of the ground, a finished hike is exact also without a barometer', () => {
  const { points, truth } = hike(6);
  const heights = bestHeights(points, truth.map((p) => p.ele + 2));
  const { ascent, descent } = hikeStats(points.map((p, i) => ({ ...p, ele: heights[i] })), true);
  expect(heights[200]).toBeCloseTo(1202, 1);
  expect(ascent).toBeCloseTo(399, -1);
  expect(descent).toBe(0);
});

test('without heights there is no climb', () => {
  const points = hike(3).points.map((p) => ({ ...p, ele: null }));
  expect(bestHeights(points).every((h) => h === null)).toBe(true);
  expect(bestHeights([])).toEqual([]);
  expect(hikeStats(points)).toMatchObject({ ascent: 0, descent: 0 });
});

test('hikeStats skips the gap across a pause, and long rests', () => {
  const pt = (segment: number, lat: number, t: number): TrackPoint => ({ id: 0, segment, lat, lng: 11, ele: null, t });
  const s = hikeStats([
    pt(0, 47, 0),
    pt(0, 47.001, 80_000), // 111 m in 80 s
    pt(0, 47.00105, 1_280_000), // 5 m in 20 min: a rest
    pt(1, 47.1, 2_000_000), // 11 km away after a pause
    pt(1, 47.101, 2_080_000),
  ]);
  expect(s.distance).toBeCloseTo(228, -1);
  expect(s.movingMs).toBe(164_000); // The 5 m were walked too, at 1.4 m/s.
  expect(hikeStats([pt(0, 47, 0), pt(0, 47.00001, 600_000)]).movingMs).toBe(0);
});

test('air pressure becomes a height', () => {
  expect(heightOf(101.325)).toBeCloseTo(0, 5);
  expect(heightOf(89.875)).toBeCloseTo(1000, -1); // standard atmosphere
  expect(heightOf(79.495)).toBeCloseTo(2000, -1);
  const readings = [{ t: 0, height: 100 }, { t: 10_000, height: 110 }, { t: 100_000, height: 200 }];
  expect(readingAt(readings, 5000)).toBe(105);
  expect(readingAt(readings, 10_000)).toBe(110);
  expect(readingAt(readings, 35_000)).toBe(110);
  expect(readingAt(readings, 50_000)).toBeNull(); // It was not running.
  expect(readingAt(readings, 120_000)).toBe(200);
  expect(readingAt([], 0)).toBeNull();
});

test('each part of a hike keeps its own heights', () => {
  const first = hike(2, { n: 20 }).points;
  const second = hike(2, { n: 20, segment: 1 }).points.map((p) => ({ ...p, t: p.t + 5_000_000 }));
  const heights = bestHeights([...first, ...second], [...first.map(() => 500), ...second.map(() => 900)]);
  expect(heights.slice(0, 20).every((h) => h === 500)).toBe(true);
  expect(heights.slice(20).every((h) => h === 900)).toBe(true);
});

/** A ride straight north, a point each time the bike is 20 m further. `speeds`: metres per second, for so many seconds each. */
function ride(speeds: [speed: number, seconds: number][]) {
  const points: TrackPoint[] = [{ id: 1, segment: 0, t: 0, ...at(0, 0), ele: null }];
  let [north, last, t] = [0, 0, 0];
  for (const [speed, seconds] of speeds) {
    for (let i = 0; i < seconds; i++) {
      t += 1000;
      north += speed;
      if (north - last < 20) continue;
      last = north;
      points.push({ id: points.length + 1, segment: 0, t, ...at(north, 0), ele: null });
    }
  }
  return points;
}

test('a red light is no time in movement on a bike, and walking uphill still is on a hike', () => {
  const points = ride([[6, 300], [0, 45], [6, 300]]);
  expect(hikeStats(points, false, 'ride').movingMs / 1000).toBeCloseTo(600, -1);
  // The same 20 m in 48 s are a slow step for someone on foot.
  expect(hikeStats(points).movingMs / 1000).toBeCloseTo(645, -1);
});

test('the highest speed has to last, so one wrong position is none', () => {
  const points = ride([[5, 200], [12, 30], [5, 200]]);
  expect(topSpeed(points)).toBeCloseTo(12, 0);
  const wrong = points.map((p, i) => (i === 20 ? { ...p, ...at(20 * 20 + 25, 0) } : p));
  expect(topSpeed(wrong)).toBeLessThan(13);
  // A gap in the signal is only known as an average.
  expect(topSpeed([points[0], { ...points[1], t: 100_000, ...at(700, 0) }])).toBeCloseTo(7, 1);
  expect(topSpeed(points.slice(0, 2))).toBe(0);
  expect(topSpeed([])).toBe(0);
});

test('the speed right now is that of the last half minute, and nothing for someone who stands', () => {
  const points = ride([[3, 300], [8, 60]]);
  const end = points.at(-1)!.t;
  const { distance, ms } = lately(points, end + 2000)!;
  expect(distance / (ms / 1000)).toBeCloseTo(8, 0);
  expect(lately(points, end + 40_000)).toBeNull();
  expect(lately(points.slice(0, 1), 0)).toBeNull();
  // After a break, the way before does not count.
  expect(lately([...points, { ...points[0], segment: 1, t: end + 1000 }], end + 2000)).toBeNull();
});
