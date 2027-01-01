import { expect, test } from 'vitest';
import { cleanLine } from '../src/lib/clean';
import type { Fix } from '../src/lib/geo';

const M = 111195;
const EAST = M * Math.cos((47 * Math.PI) / 180);
type Spot = [x: number, y: number];

/** The same numbers each time. */
function dice(seed: number) {
  const even = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  return () => Math.sqrt(-2 * Math.log(even() || 1e-9)) * Math.cos(2 * Math.PI * even());
}
/** Where someone is after so many metres. */
function along(way: Spot[], metres: number): Spot {
  for (let i = 1; i < way.length; i++) {
    const [[a, b], [c, d]] = [way[i - 1], way[i]];
    const long = Math.hypot(c - a, d - b);
    if (metres <= long) return [a + ((c - a) * metres) / long, b + ((d - b) * metres) / long];
    metres -= long;
  }
  return way[way.length - 1];
}
const lengthOf = (way: Spot[]) => way.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - way[i][0], y - way[i][1]), 0);

/**
 * What GPS measures about every 5 m of a way. Its places are off by some metres, mostly to one side for a while, and its speed and direction by little.
 * `jumps` is the part of the accuracy by which they also jump from one to the next.
 */
function measure(way: Spot[], { speed = 1.3, accuracy = 8, seed = 1, jumps = 0.25, more = {} as Partial<Fix> } = {}) {
  const chance = dice(seed * 7919);
  const every = Math.max(1, Math.round(5 / speed));
  const truth: Spot[] = [];
  const fixes: Fix[] = [];
  let [slow, quick]: Spot[] = [[0, 0], [0, 0]];
  for (let s = 0; s * speed < lengthOf(way); s += every) {
    slow = slow.map((e) => e * 0.9 + accuracy * 0.18 * chance()) as Spot;
    quick = [accuracy * jumps * chance(), accuracy * jumps * chance()];
    const [x, y] = along(way, s * speed);
    const [fromX, fromY] = along(way, Math.max(0, s * speed - speed));
    const [east, north] = [x - fromX + 0.3 * chance(), y - fromY + 0.3 * chance()];
    truth.push([x, y]);
    fixes.push({
      lat: 47 + (y + slow[1] + quick[1]) / M, lng: 9 + (x + slow[0] + quick[0]) / EAST, ele: null, accuracy, t: s * 1000,
      speed: Math.hypot(east, north), speedAccuracy: 0.3, course: ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360, courseAccuracy: 12, ...more,
    });
  }
  return { fixes, truth };
}
const flat = (points: { lat: number; lng: number }[]) => points.map((p): Spot => [(p.lng - 9) * EAST, (p.lat - 47) * M]);
const share = (numbers: number[], part: number) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length * part)];
/** How far 9 of 10 points are off, and how many degrees 9 of 10 pieces of the line point in a wrong direction. */
function judge(line: Spot[], truth: Spot[]) {
  const angle = (way: Spot[], i: number) => Math.atan2(way[i][1] - way[i - 1][1], way[i][0] - way[i - 1][0]);
  const wrong = line.slice(1).map((_, i) => Math.abs(((angle(line, i + 1) - angle(truth, i + 1) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI));
  return { off: share(line.map(([x, y], i) => Math.hypot(x - truth[i][0], y - truth[i][1])), 0.9), tilt: (share(wrong, 0.9) * 180) / Math.PI };
}
/** How often a line turns by more than 60°. Points in the same place have no direction. */
function sharpTurns(line: Spot[]) {
  const pieces = line.slice(1).map(([x, y], i) => [x - line[i][0], y - line[i][1]]).filter(([x, y]) => Math.hypot(x, y) >= 1);
  return pieces.slice(1).filter(([x, y], i) => Math.abs(Math.atan2(pieces[i][0] * y - pieces[i][1] * x, pieces[i][0] * x + pieces[i][1] * y)) > Math.PI / 3).length;
}

const STREETS: Spot[] = [[0, 0], [140, 20], [150, -90], [290, -110], [310, 60], [420, 40], [400, -130], [560, -160], [590, 0], [760, 30]];
const SEEDS = [1, 2, 3, 4, 5];

test.each([['walk', 1.3, 8], ['run', 2.8, 8], ['run with a bad signal', 2.8, 15], ['ride', 5.5, 8]])('a zigzag becomes the line that was walked: %s', (_, speed, accuracy) => {
  for (const seed of SEEDS) {
    const { fixes, truth } = measure(STREETS, { speed, accuracy, seed });
    const [before, after] = [judge(flat(fixes), truth), judge(flat(cleanLine(fixes)), truth)];
    expect(before.tilt).toBeGreaterThan(speed === 5.5 ? 15 : 25);
    expect(after.tilt).toBeLessThan(before.tilt / 2);
    expect(after.off).toBeLessThan(before.off);
  }
});

test('whoever is slow gets no zigzag either, even if GPS is weak', () => {
  let [before, after, tilt] = [0, 0, 0];
  for (const seed of SEEDS) {
    const { fixes, truth } = measure([[0, 0], [500, 0]], { speed: 0.5, accuracy: 15, jumps: 0.5, seed });
    const line = flat(cleanLine(fixes));
    before += sharpTurns(flat(fixes));
    after += sharpTurns(line);
    tilt += judge(line, truth).tilt / SEEDS.length;
  }
  expect(before).toBeGreaterThan(300);
  expect(after).toBeLessThan(4);
  expect(tilt).toBeLessThan(32);
});

// Slow people are hard to measure. Some phones say far too little about their speed, or nothing.
test.each([['the speed', {}, 0.05], ['too little speed', { speed: 0.2 }, 0.1], ['no speed', { speed: -1, speedAccuracy: -1, course: -1, courseAccuracy: -1 }, 0.1]])('hairpins stay, and the line is as long as the way, if the phone says %s', (_, more, wrong) => {
  // Up a slope: 70 m to one side, and back 15 m higher.
  const way = Array.from({ length: 16 }, (_, i): Spot => [(Math.floor((i + 1) / 2) % 2) * 70, Math.floor(i / 2) * 15]);
  const lengths = SEEDS.map((seed) => {
    const { fixes } = measure(way, { speed: 1, accuracy: 6, seed, more });
    const line = flat(cleanLine(fixes));
    for (const [x, y] of way) expect(Math.min(...line.map((p) => Math.hypot(p[0] - x, p[1] - y)))).toBeLessThan(9);
    return { before: lengthOf(flat(fixes)) / lengthOf(way), after: lengthOf(line) / lengthOf(way) };
  });
  const mean = (numbers: number[]) => numbers.reduce((a, b) => a + b) / numbers.length;
  expect(mean(lengths.map((l) => l.before))).toBeGreaterThan(1.08);
  expect(Math.abs(mean(lengths.map((l) => l.after)) - 1)).toBeLessThan(wrong);
});

test('the line begins where someone stood until they left, not behind them', () => {
  // The first position is rough, as usual. They leave at some moment in the 12 seconds after it.
  const fixes = Array.from({ length: 30 }, (_, i): Fix => ({
    lat: 47 + (i * 5) / M, lng: 9, ele: null, accuracy: i ? 8 : 25, t: (i ? 12 + i * 4 : 0) * 1000, speed: i ? 1.25 : 0, speedAccuracy: 0.3, course: i ? 0 : -1, courseAccuracy: 12,
  }));
  const [[, first], [, second]] = flat(cleanLine(fixes));
  expect(first).toBeGreaterThan(-5);
  expect(second).toBeCloseTo(5, 0);
});

test('a stop makes no hook, although GPS moved by some metres meanwhile', () => {
  for (const [east, north] of [[7, 0], [-7, 0], [4, -6], [-4, 6]]) {
    const fixes = Array.from({ length: 40 }, (_, i): Fix => {
      const [x, y, stop] = i < 20 ? [0, 0, 0] : [east, north, 30];
      return { lat: 47 + (i * 5 + y) / M, lng: 9 + x / EAST, ele: null, accuracy: 8, t: (i * 4 + stop) * 1000, speed: 1.3, speedAccuracy: 0.3, course: 0, courseAccuracy: 12 };
    });
    const line = flat(cleanLine(fixes));
    for (const [i, [x, y]] of line.slice(1).entries()) {
      expect(Math.abs(x - line[i][0])).toBeLessThan(2);
      expect(y - line[i][1]).toBeGreaterThan(-0.5);
    }
  }
});

test('an echo from a wall hardly moves the line, although the phone says it is exact', () => {
  const { fixes, truth } = measure([[0, 0], [0, 400]], { speed: 2.8 });
  const wrong = fixes.map((f, i) => (i >= 30 && i < 33 ? { ...f, lng: f.lng + 45 / EAST } : f));
  const off = flat(cleanLine(wrong)).map(([x, y], i) => Math.hypot(x - truth[i][0], y - truth[i][1]));
  expect(Math.max(...off)).toBeLessThan(15);
});

test('a phone that knows no direction gets a straighter line too', () => {
  for (const more of [{ course: -1, courseAccuracy: -1 }, { course: null }, { courseAccuracy: -1 }, { speed: null, course: null }, { speed: -1, speedAccuracy: -1, course: -1, courseAccuracy: -1 }]) {
    for (const seed of SEEDS) {
      const { fixes, truth } = measure(STREETS, { more, seed });
      const [before, after] = [judge(flat(fixes), truth), judge(flat(cleanLine(fixes)), truth)];
      expect(after.tilt).toBeLessThan(before.tilt * 0.8);
      expect(after.off).toBeLessThan(before.off * 1.1);
    }
  }
});

test('a long stop, a gap and positions from the same moment are no problem', () => {
  const { fixes } = measure([[0, 0], [300, 0]]);
  expect(cleanLine([])).toEqual([]);
  const [one] = cleanLine(fixes.slice(0, 1));
  expect(one.lat).toBeCloseTo(fixes[0].lat, 5);
  const later = [...fixes, ...fixes.map((f) => ({ ...f, t: f.t + 3 * 3_600_000, lat: f.lat + 0.01 })), ...fixes.slice(-2).map((f) => ({ ...f, t: f.t + 3 * 3_600_000, lat: f.lat + 0.01 }))];
  const line = cleanLine(later);
  expect(line).toHaveLength(later.length);
  line.forEach((p, i) => expect(Math.hypot((p.lat - later[i].lat) * M, (p.lng - later[i].lng) * EAST)).toBeLessThan(15));
});
