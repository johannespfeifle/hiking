import { describe, expect, test } from 'vitest';
import { apart, densify, distance, knownHeight, nearestLine, pathLength, simplify, splitTrack, startTime, trackFilter, walkingTimeMs, type Fix } from '../src/lib/geo';

test('distance: one degree of latitude is about 111.2 km', () => {
  expect(distance({ lat: 47, lng: 11 }, { lat: 48, lng: 11 })).toBeCloseTo(111195, -1);
});

test('densify keeps corners and length, and limits the sample count', () => {
  const pts = densify([[11, 47], [11.1, 47], [11.1, 47.1]].map(([lng, lat]) => ({ lng, lat, ele: null })));
  expect(pts.length).toBeLessThanOrEqual(2003);
  expect(pts.some((p) => p.lng === 11.1 && p.lat === 47)).toBe(true);
  expect(pathLength(pts)).toBeCloseTo(distance({ lat: 47, lng: 11 }, { lat: 47, lng: 11.1 }) + 11119.5, -1);
});

test('the track leaves out bad, stale and impossible fixes', () => {
  const accept = trackFilter();
  const fix = { lat: 47, lng: 11, ele: 500, accuracy: 10, t: 10_000 };
  expect(accept(fix, 9_000, null)).toBe(true);
  expect(accept({ ...fix, accuracy: 80 }, 9_000, null)).toBe(false);
  expect(accept({ ...fix, accuracy: null }, 9_000, null)).toBe(false);
  expect(accept(fix, 11_000, null)).toBe(false);
  expect(accept(fix, 0, { lat: 47.1, lng: 11, t: 9_000 })).toBe(false);
  expect(accept(fix, 0, { lat: 47, lng: 11, t: 10_000 })).toBe(false);
});

/** Which of these places, in metres to the north after so many seconds, become points of the track. */
function kept(places: [metres: number, seconds: number, speed?: number][]) {
  const accept = trackFilter();
  const good: Fix[] = [];
  for (const [metres, seconds, speed = -1] of places) {
    const fix = { lat: 47 + metres / 111195, lng: 11, ele: null, accuracy: 20, speed, t: seconds * 1000 };
    if (accept(fix, 0, good.at(-1) ?? null)) good.push(fix);
  }
  return good.map((f) => Math.round((f.lat - 47) * 111195));
}

test('a rough position only counts without an exact one for a while', () => {
  const accept = trackFilter();
  const at = (metres: number, seconds: number, accuracy: number): Fix => ({ lat: 47 + metres / 111195, lng: 11, ele: null, accuracy, speed: 1, t: seconds * 1000 });
  expect(accept(at(0, 5, 30), 0, null)).toBe(false); // GPS is still starting.
  expect(accept(at(10, 10, 5), 0, null)).toBe(true);
  expect(accept(at(20, 20, 25), 0, at(10, 10, 5))).toBe(false);
  expect(accept(at(40, 41, 25), 0, at(10, 10, 5))).toBe(true); // A gorge.
  expect(accept(at(40, 41, 50), 0, at(10, 10, 5))).toBe(false);
});

test('a position that jumps away needs a second one that agrees', () => {
  // Out and back again, as rough positions do.
  expect(kept([[0, 0], [10, 10], [60, 11], [20, 20], [30, 30]])).toEqual([0, 10, 20, 30]);
  expect(kept([[0, 0], [10, 10], [60, 11], [-40, 12], [20, 20]])).toEqual([0, 10, 20]);
  // Really somewhere else, for example after a tunnel.
  expect(kept([[0, 0], [900, 60], [910, 70], [920, 80]])).toEqual([0, 910, 920]);
  // Slow enough to have been walked while nothing was heard.
  expect(kept([[0, 0], [270, 600]])).toEqual([0, 270]);
});

test('a ride is no jump, because the phone knows how fast it is', () => {
  expect(kept([[0, 0, 7], [70, 10, 7], [140, 20, 7], [160, 24, 3]])).toEqual([0, 70, 140, 160]);
  expect(kept([[0, 0], [70, 10], [140, 20], [210, 30], [220, 40]])).toEqual([0, 220]);
});

test('points that are too close to each other are left out', () => {
  const at = (...metres: number[]) => metres.map((m) => ({ lat: 47 + m / 111195, lng: 11 }));
  const metres = (spots: { lat: number }[]) => spots.map((s) => Math.round((s.lat - 47) * 111195));
  expect(metres(apart(at(0, 1, 3, 9.95, 12, 25), null, 10))).toEqual([0, 10, 25]);
  expect(metres(apart(at(1, 3, 15), at(0)[0], 10))).toEqual([15]);
  expect(apart(at(1, 2), at(0)[0], 10)).toEqual([]);
});

test('a position from just before the start is the first point, an old one is not', () => {
  expect(startTime(98_000, 100_000)).toBe(100_000);
  expect(startTime(80_000, 100_000)).toBe(80_000);
  expect(startTime(103_000, 100_000)).toBe(103_000);
});

test('the walking time is close to that of the official signs', () => {
  // Stages of SwitzerlandMobility: km, metres up, metres down, hours. From search.ch and myswitzerland.com, 30 December 2026.
  const stages = [
    [23, 1550, 1100, 8], [20, 1150, 1400, 6.67], [22, 2000, 1400, 9], [17, 1450, 1700, 7.25], // Via Alpina 10 to 13
    [28, 740, 950, 7.42], [17, 780, 300, 5], [19, 600, 950, 5.58], [29, 880, 950, 8], [30, 950, 1150, 8.33], // ViaJacobi 3 to 6 and 23
    [17, 1350, 300, 5.83], [13, 800, 380, 4.17], [18, 840, 1050, 5.75], [18, 900, 760, 5.58], [21, 1050, 620, 6.33], [17, 460, 860, 4.67], // Jura 7, 10, 12 to 15
    [10, 280, 280, 2.67], [6, 204, 233, 1.67], // near Zurich
  ];
  const errors = stages.map(([km, up, down, hours]) => walkingTimeMs(km * 1000, up, down) / 3_600_000 / hours - 1);
  expect(Math.min(...errors)).toBeGreaterThan(-0.05);
  expect(Math.max(...errors)).toBeLessThan(0.06);
  expect(walkingTimeMs(1000, null, null)).toBe(13 * 60_000);
});

test('a height is only known with an accuracy', () => {
  expect(knownHeight(1240, 6)).toBe(1240);
  expect(knownHeight(0, 6)).toBe(0);
  expect(knownHeight(0, -1)).toBeNull(); // iPhone, position from Wi-Fi
  expect(knownHeight(1240, 40)).toBeNull(); // too rough
  expect(knownHeight(0, 0)).toBeNull(); // Android, position from the network
  expect(knownHeight(1240, null)).toBe(1240);
  expect(knownHeight(0, undefined)).toBeNull();
  expect(knownHeight(null, null)).toBeNull();
});

test('simplify keeps the ends and the bends, and nothing on a straight line', () => {
  const at = (lat: number, lng: number) => ({ lat, lng });
  const straight = Array.from({ length: 50 }, (_, i) => at(47 + i * 0.0001, 11));
  expect(simplify(straight, 4)).toEqual([straight[0], straight[49]]);
  // About 7.6 m beside the line, then only 2.3 m.
  expect(simplify([at(47, 11), at(47.0005, 11.0001), at(47.001, 11)], 4)).toHaveLength(3);
  expect(simplify([at(47, 11), at(47.0005, 11.00003), at(47.001, 11)], 4)).toHaveLength(2);
  expect(simplify([], 4)).toEqual([]);
});

test('a tap finds the nearest line, also between its points', () => {
  const line = (lng: number) => [[{ lat: 47, lng }, { lat: 47.02, lng }]];
  const lines = [line(11), line(11.001), []];
  // At this zoom, 22 points on the screen are about 143 m.
  expect(nearestLine(lines, [11.0001, 47.01], 13)).toBe(0);
  expect(nearestLine(lines, [11.0009, 47.0123], 13)).toBe(1);
  expect(nearestLine(lines, [11.004, 47.01], 13)).toBe(-1);
  // The end of a line counts, not what would come after it.
  expect(nearestLine(lines, [11, 47.03], 13)).toBe(-1);
});

describe('a track in two parts', () => {
  const points = Array.from({ length: 500 }, (_, i) => i);
  test('together they are the whole track, and they share one point', () => {
    for (let n = 0; n <= 500; n++) {
      const { done, end } = splitTrack(points.slice(0, n));
      expect([...done, ...end.slice(done.length ? 1 : 0)]).toEqual(points.slice(0, n));
      if (done.length) expect(end[0]).toBe(done.at(-1));
      expect(end.length).toBeLessThanOrEqual(100);
    }
  });
  test('the long part rarely changes', () => {
    const lengths = points.map((_, n) => splitTrack(points.slice(0, n)).done.length);
    expect(new Set(lengths).size).toBe(9);
  });
});

test('what is a jump depends on the sport', () => {
  const m = 1 / 111195;
  const near = { lat: 47, lng: 9, ele: null, accuracy: 5, speed: 6, t: 0 };
  // 45 m in 3 s. The phone only says 6 m/s.
  const far = { ...near, lat: 47 + 45 * m, t: 3000 };
  expect(trackFilter()(far, 0, near)).toBe(false);
  expect(trackFilter()(far, 0, near, 20)).toBe(true);
  expect(trackFilter()({ ...far, lat: 47 + 90 * m }, 0, near, 20)).toBe(false);
});
