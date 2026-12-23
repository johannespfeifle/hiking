import { expect, test } from 'vitest';
import { joinLegs, NoPathError, parseRoute, routeUrl } from '../src/lib/brouter';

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
    'https://brouter.de/brouter?lonlats=11.000000%2C47.000000%7C11.123457%2C47.500000&profile=hiking-mountain&alternativeidx=0&format=geojson',
  );
});

test('reads routes, and treats plain text errors as "no path"', () => {
  expect(parseRoute(answer)).toEqual([[11.0001, 47.0001], [11.001, 47.002]]);
  for (const bad of ['target island detected for section 0', '', '{}', 'null', '{"features":[]}']) {
    expect(() => parseRoute(bad)).toThrow(NoPathError);
  }
});

test('joins sections, connects the tapped points and bridges gaps', () => {
  expect(joinLegs([[0, 0], [1, 0], [2, 0]], [[[0, 0], [0.5, 1], [0.9, 0]], null])).toEqual([
    [0, 0], [0.5, 1], [0.9, 0], [1, 0], [2, 0],
  ]);
  expect(joinLegs([], [])).toEqual([]);
});
