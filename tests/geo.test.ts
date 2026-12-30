import { describe, expect, test } from 'vitest';
import { acceptFix, climb, densify, distance, hikeStats, knownHeight, nearestLine, pathLength, simplify, splitTrack, startTime, walkingTimeMs } from '../src/lib/geo';
import type { TrackPoint } from '../src/lib/types';

test('distance: one degree of latitude is about 111.2 km', () => {
  expect(distance({ lat: 47, lng: 11 }, { lat: 48, lng: 11 })).toBeCloseTo(111195, -1);
});

test('densify keeps corners and length, and limits the sample count', () => {
  const pts = densify([[11, 47], [11.1, 47], [11.1, 47.1]].map(([lng, lat]) => ({ lng, lat, ele: null })));
  expect(pts.length).toBeLessThanOrEqual(503);
  expect(pts.some((p) => p.lng === 11.1 && p.lat === 47)).toBe(true);
  expect(pathLength(pts)).toBeCloseTo(distance({ lat: 47, lng: 11 }, { lat: 47, lng: 11.1 }) + 11119.5, -1);
});

test('climb ignores noise but counts real climbs', () => {
  expect(climb(Array.from({ length: 500 }, (_, i) => 100 + (i % 2) * 2))).toEqual({ ascent: 0, descent: 0 });
  expect(climb([0, 50, 100, 60, 160])).toEqual({ ascent: 200, descent: 40 });
  expect(climb([null, 5])).toBeNull();
});

test('a height that jumps is not a climb', () => {
  const steady = Array.from({ length: 60 }, (_, i) => 1000 + i * 2);
  const jumps = steady.map((h, i) => (i % 15 === 7 ? h + 80 : h));
  const options = { threshold: 5, radius: 3 };
  expect(climb(jumps, options)!.ascent).toBeCloseTo(climb(steady, options)!.ascent, -1);
  expect(climb(jumps, options)!.descent).toBe(0);
});

const pt = (segment: number, lat: number, t: number, ele: number | null = null): TrackPoint => ({
  id: 0, segment, lat, lng: 11, ele, t,
});

test('hikeStats skips the gap across a pause, and long rests', () => {
  const s = hikeStats([
    pt(0, 47, 0),
    pt(0, 47.001, 80_000), // 111 m in 80 s
    pt(0, 47.00105, 1_280_000), // 5 m in 20 min: a rest
    pt(1, 47.1, 2_000_000), // 11 km away after a pause
    pt(1, 47.101, 2_080_000),
  ]);
  expect(s.distance).toBeCloseTo(228, -1);
  expect(s.movingMs).toBe(160_000);
});

test('acceptFix rejects bad, stale and impossible fixes', () => {
  const fix = { lat: 47, lng: 11, ele: 500, accuracy: 10, t: 10_000 };
  expect(acceptFix(fix, 9_000, null)).toBe(true);
  expect(acceptFix({ ...fix, accuracy: 80 }, 9_000, null)).toBe(false);
  expect(acceptFix({ ...fix, accuracy: null }, 9_000, null)).toBe(false);
  expect(acceptFix(fix, 11_000, null)).toBe(false);
  expect(acceptFix(fix, 0, { lat: 47.1, lng: 11, t: 9_000 })).toBe(false);
  expect(acceptFix(fix, 0, { lat: 47, lng: 11, t: 10_000 })).toBe(false);
});

test('a position from just before the start is the first point, an old one is not', () => {
  expect(startTime(98_000, 100_000)).toBe(100_000);
  expect(startTime(80_000, 100_000)).toBe(80_000);
  expect(startTime(103_000, 100_000)).toBe(103_000);
});

test('walking time follows DIN 33466', () => {
  // 8 km = 2 h, 600 m up = 2 h, 500 m down = 1 h -> 3 h + half of 2 h
  expect(walkingTimeMs(8000, 600, 500)).toBeCloseTo(4 * 3600000);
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
