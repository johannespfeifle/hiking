import { expect, test } from 'vitest';
import { buildGpx, parseGpx } from '../src/lib/gpx';
import { SPORTS } from '../src/lib/sports';

test('round trip keeps points, heights and special characters', () => {
  const points = [
    { lat: 47.123456, lng: 11.5, ele: 800.5, t: 0 },
    { lat: 47.2, lng: -11.6, ele: null, t: 1000 },
  ];
  const back = parseGpx(buildGpx('Höhle & <Gipfel>', [points]));
  expect(back.name).toBe('Höhle & <Gipfel>');
  expect(back.points).toEqual(points.map(({ t, ...p }) => p));
});

test('reads routes, namespaces and a single segment', () => {
  const r = parseGpx(
    '\uFEFF<g:gpx xmlns:g="x"><g:rte><g:name>123</g:name><g:rtept lat="1" lon="2"/><g:rtept lat="0" lon="0"><g:ele>5</g:ele></g:rtept></g:rte></g:gpx>',
  );
  expect(r).toEqual({ name: '123', points: [{ lat: 1, lng: 2, ele: null }, { lat: 0, lng: 0, ele: 5 }] });
});

test('explains unusable files', () => {
  expect(() => parseGpx('hello')).toThrow('not a valid GPX');
  expect(() => parseGpx('<html></html>')).toThrow('not a valid GPX');
  expect(() => parseGpx('<gpx><trk></trk></gpx>')).toThrow('no track');
  expect(() => parseGpx('<gpx><trk><trkseg><trkpt lat="999" lon="1"/></trkseg></trk></gpx>')).toThrow('no track');
  expect(() => parseGpx('<gpx></gpx>')).toThrow('no track');
});

test('other apps learn from the file what it was', () => {
  const gpx = buildGpx('R', [[{ lat: 47, lng: 11, ele: 1 }, { lat: 47.1, lng: 11, ele: 2 }]], SPORTS.ride.gpx);
  expect(gpx).toContain('<name>R</name>\n    <type>cycling</type>\n    <trkseg>');
  expect(parseGpx(gpx).points).toHaveLength(2);
});
