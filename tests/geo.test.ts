import { describe, expect, test } from 'vitest';
import { densify, distance, knownHeight, nearestLine, pathLength, simplify, splitTrack } from '../src/lib/geo';
import { timeFor } from '../src/lib/sports';

test('distance: one degree of latitude is about 111.2 km', () => {
  expect(distance({ lat: 47, lng: 11 }, { lat: 48, lng: 11 })).toBeCloseTo(111195, -1);
});

test('densify keeps corners and length, and limits the sample count', () => {
  const pts = densify([[11, 47], [11.1, 47], [11.1, 47.1]].map(([lng, lat]) => ({ lng, lat, ele: null })));
  expect(pts.length).toBeLessThanOrEqual(2003);
  expect(pts.some((p) => p.lng === 11.1 && p.lat === 47)).toBe(true);
  expect(pathLength(pts)).toBeCloseTo(distance({ lat: 47, lng: 11 }, { lat: 47, lng: 11.1 }) + 11119.5, -1);
});

test('the walking time is close to that of the official signs', () => {
  // Stages of SwitzerlandMobility: km, metres up, metres down, hours. From search.ch and myswitzerland.com, 30 December 2026.
  const stages = [
    [23, 1550, 1100, 8], [20, 1150, 1400, 6.67], [22, 2000, 1400, 9], [17, 1450, 1700, 7.25], // Via Alpina 10 to 13
    [28, 740, 950, 7.42], [17, 780, 300, 5], [19, 600, 950, 5.58], [29, 880, 950, 8], [30, 950, 1150, 8.33], // ViaJacobi 3 to 6 and 23
    [17, 1350, 300, 5.83], [13, 800, 380, 4.17], [18, 840, 1050, 5.75], [18, 900, 760, 5.58], [21, 1050, 620, 6.33], [17, 460, 860, 4.67], // Jura 7, 10, 12 to 15
    [10, 280, 280, 2.67], [6, 204, 233, 1.67], // near Zurich
  ];
  const errors = stages.map(([km, up, down, hours]) => timeFor('hike', km * 1000, up, down) / 3_600_000 / hours - 1);
  expect(Math.min(...errors)).toBeGreaterThan(-0.05);
  expect(Math.max(...errors)).toBeLessThan(0.06);
  expect(timeFor('hike', 1000, null, null)).toBe(13 * 60_000);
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
