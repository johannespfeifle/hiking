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

test('a recorded hike also says what GPS measured, and every app can still read it', () => {
  const points = [{ lat: 47, lng: 11, ele: 1, t: 0 }, { lat: 47.1, lng: 11, ele: 2, t: 1000 }];
  const gps = (lat: number, speed: number) => ({ lat, lng: 11.00001, ele: 7, t: 0, accuracy: 4.7321, speed, speedAccuracy: 0.4, course: -1, courseAccuracy: -1 });
  const gpx = buildGpx('H', [[points[0]], [points[1]]], 'hiking', [gps(47.00002, 1.234), gps(47.10002, -1)]);
  expect(gpx).toContain('xmlns:app=');
  expect(gpx).toContain('</time><extensions><app:gps lat="47.000020" lon="11.000010" accuracy="4.73" speed="1.23" speedAccuracy="0.4"/></extensions></trkpt>');
  expect(gpx).toContain('<app:gps lat="47.100020" lon="11.000010" accuracy="4.73" speedAccuracy="0.4"/>');
  expect(parseGpx(gpx).points).toEqual(points.map(({ t, ...p }) => p));
  expect(buildGpx('R', [points], undefined, null)).not.toContain('app');
});

test('other apps learn from the file what it was', () => {
  const gpx = buildGpx('R', [[{ lat: 47, lng: 11, ele: 1 }, { lat: 47.1, lng: 11, ele: 2 }]], SPORTS.ride.gpx);
  expect(gpx).toContain('<name>R</name>\n    <type>cycling</type>\n    <trkseg>');
  expect(parseGpx(gpx).points).toHaveLength(2);
});
