import { expect, test } from 'vitest';
import { densify } from '../src/lib/geo';
import { joinLegs, NoPathError, parseRoute, routeUrl, splitLegs } from '../src/lib/brouter';
import { measure } from '../src/lib/days';
import type { Ground, LngLat, Way } from '../src/lib/types';
import { groundParts, readWay, wayLengths } from '../src/lib/ways';

const way = (ground: Ground): Way => ({ ground, type: 'trail' });

// Same layout as FormatJson.java of the BRouter server writes it.
const answer = `{
  "type": "FeatureCollection",
  "features": [
    { "type": "Feature", "properties": { "creator": "BRouter-1.7.8", "track-length": "180", "messages": [["Longitude"]] },
      "geometry": { "type": "LineString", "coordinates": [
          [11.0001, 47.0001, 801.25],
          [11.001, 47.002]
        ] } }
  ]
}`;

test('builds the request', () => {
  expect(routeUrl([11, 47], [11.1234567, 47.5])).toBe(
    'https://brouter.de/brouter?lonlats=11.000000%2C47.000000%7C11.123457%2C47.500000&profile=hiking-mountain&alternativeidx=0&format=geojson&profile:path_preference=3',
  );
  const ride = routeUrl([11, 47], [11.1, 47.5], 'ride');
  expect(ride).toContain('&profile=trekking&');
  expect(ride).not.toContain('path_preference');
});

test('reads routes, and treats plain text errors as "no path"', () => {
  expect(parseRoute(answer)).toEqual([{ lng: 11.0001, lat: 47.0001, ele: null }, { lng: 11.001, lat: 47.002, ele: null }]);
  for (const bad of ['target island detected for section 0', '', '{}', 'null', '{"features":[]}']) {
    expect(() => parseRoute(bad)).toThrow(NoPathError);
  }
  // A busy server is not the same as "no path", which would never be asked again.
  let error: unknown;
  try {
    parseRoute('operation killed by thread-priority-watchdog after 0 seconds');
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(NoPathError);
});

test('joins sections, connects the tapped points and bridges gaps', () => {
  const leg = [[0, 0], [0.5, 1], [0.9, 0]].map(([lng, lat]) => ({ lng, lat, ele: null, way: way('path') }));
  const joined = joinLegs([[0, 0], [1, 0], [2, 0]], [leg, null]);
  expect(joined.map((p) => [p.lng, p.lat])).toEqual([[0, 0], [0.5, 1], [0.9, 0], [1, 0], [2, 0]]);
  // A long way from the trail to the tapped point is not known, and neither is a straight line.
  expect(joined.map((p) => p.way?.ground)).toEqual([undefined, 'path', 'path', undefined, undefined]);
  expect(joinLegs([], [])).toEqual([]);
});

test('a few metres next to the trail count as the trail', () => {
  const leg = [[11.0001, 47], [11.01, 47], [11.02, 47]].map(([lng, lat], i) => ({ lng, lat, ele: null, ...(i && { way: way(i === 1 ? 'gravel' : 'path') }) }));
  expect(joinLegs([[11, 47], [11.0202, 47]], [leg]).map((p) => p.way?.ground)).toEqual([undefined, 'gravel', 'gravel', 'path', 'path']);
});

test('reads the ground of each stretch', () => {
  // About 76 m between two points. The server says 80, 160 and 70.
  const body = JSON.stringify({
    features: [{
      properties: {
        messages: [
          ['Longitude', 'Latitude', 'Distance', 'WayTags'],
          ['11001000', '47000000', '80', 'highway=residential surface=asphalt'],
          ['11003000', '47000000', '160', 'reversedirection=yes highway=track tracktype=grade2'],
          ['11004000', '47000000', '70', 'highway=path surface=ground sac_scale=mountain_hiking'],
        ],
      },
      geometry: { coordinates: [11, 11.001, 11.002, 11.003, 11.004].map((lng) => [lng, 47, 500]) },
    }],
  });
  const points = parseRoute(body);
  expect(points.map((p) => p.way?.ground)).toEqual([undefined, 'paved', 'gravel', 'gravel', 'path']);
  // The parts in between get the same ground, for heights and for the map.
  const dense = densify(points);
  expect(dense.length).toBeGreaterThan(points.length);
  const lengths = wayLengths([dense])!;
  expect(lengths.type.mountain).toBeCloseTo(lengths.ground.path, 6);
  expect(lengths.ground.gravel / lengths.ground.paved).toBeCloseTo(2, 1);
  expect(lengths.unknown).toBe(0);
  expect(groundParts([dense]).map((p) => p.ground)).toEqual(['paved', 'gravel', 'path']);
  expect(wayLengths([[{ lng: 0, lat: 0, ele: null }, { lng: 1, lat: 0, ele: null }]])).toBeNull();
});

test.each([
  ['highway=path', 'trail path'],
  ['highway=path surface=gravel sac_scale=hiking', 'trail path'],
  ['highway=path surface=asphalt', 'trail paved'],
  ['highway=path surface=compacted', 'trail gravel'],
  ['reversedirection=yes highway=path sac_scale=alpine_hiking', 'mountain path'],
  ['highway=footway', 'foot path'],
  ['highway=footway footway=sidewalk', 'foot paved'],
  ['highway=cycleway', 'foot paved'],
  ['highway=track', 'track gravel'],
  ['highway=track tracktype=grade1', 'track paved'],
  ['highway=track tracktype=grade5', 'track path'],
  ['highway=track surface=grass', 'track path'],
  ['highway=unclassified', 'minor paved'],
  ['highway=service surface=unpaved', 'minor gravel'],
  ['highway=tertiary_link', 'road paved'],
  ['highway=primary', 'main paved'],
])('%s is %s', (tags, expected) => {
  const { type, ground } = readWay(tags)!;
  expect(`${type} ${ground}`).toBe(expected);
});

test('a ferry is no way to walk on', () => expect(readWay('route=ferry')).toBeNull());

test('a saved route gives its trails and their ground back, so that editing it needs no connection', () => {
  const at = ([lng, lat]: LngLat, ground?: Ground) => ({ lng, lat, ele: null, ...(ground && { way: way(ground) }) });
  const out = [at([8.0003, 46.601]), at([8.004, 46.606], 'paved'), at([8.0101, 46.609], 'path')];
  const back = [at([8.0101, 46.609]), at([8.004, 46.606], 'path'), at([8.0003, 46.601], 'paved')];
  // A straight street with a known ground is not the same as a missing trail.
  const street = [at([8, 46.6]), at([8, 46.603], 'gravel'), at([8, 46.606], 'paved')];
  const waypoints: LngLat[] = [[8, 46.6], [8.0103, 46.6091], [8.02, 46.61], [8.0103, 46.6091], [8, 46.6], [8, 46.606]];
  const saved = JSON.parse(JSON.stringify(measure([densify(joinLegs(waypoints, [out, null, null, back, street]))])));
  const legs = splitLegs(waypoints, saved.points);
  expect(legs.map((l) => l !== null)).toEqual([true, false, false, true, true]);
  for (const p of out) expect(Math.min(...legs[0]!.map((q) => Math.hypot(q.lng - p.lng, q.lat - p.lat)))).toBeLessThan(1e-9);
  const again = measure([densify(joinLegs(waypoints, legs))]);
  expect(again.distance).toBeCloseTo(saved.distance, 3);
  const [was, is] = [wayLengths([saved.points])!, wayLengths([again.points])!];
  for (const ground of ['paved', 'gravel', 'path'] as const) expect(is.ground[ground]).toBeCloseTo(was.ground[ground], 1);
  expect(is.unknown).toBeCloseTo(was.unknown, 1);

  expect(splitLegs([[1, 1], [8.02, 46.61]], saved.points)).toEqual([null]);
  expect(splitLegs([], [])).toEqual([]);
});
