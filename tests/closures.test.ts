import { expect, test } from 'vitest';
import { closuresUrl, parseClosures } from '../src/lib/closures';

const route = [[8, 46.6], [8.02, 46.6]].map(([lng, lat]) => ({ lng, lat, ele: null }));
const closure = (title: string, type: string, coordinates: unknown) => ({
  geometry: { type, coordinates },
  properties: { sperrungen_type_en: 'Closure', title_en: title, reason_en: 'Stone chipping', duration_en: 'until further notice', abstract_en: '<b>Path</b>  closed', land: 'wanderland' },
});

test('only closures on the route are shown', () => {
  const body = { results: [
    closure('crosses', 'LineString', [[8.01, 46.59], [8.01, 46.6001], [8.01, 46.61]]),
    closure('long', 'MultiLineString', [[[7.9, 46.6001], [8.1, 46.6001]]]),
    closure('point', 'Point', [8.005, 46.6002]),
    closure('elsewhere', 'LineString', [[8.01, 46.602], [8.01, 46.61]]),
    closure('point', 'Point', [8.006, 46.6002]),
  ] };
  expect(parseClosures(body, route).map((c) => c.title)).toEqual(['crosses', 'long', 'point']);
  expect(parseClosures(body, route)[0].text).toBe('Path closed');
  expect(parseClosures({ results: [] }, route)).toEqual([]);
  expect(() => parseClosures({ error: 1 }, route)).toThrow('could not be read');
  expect(new URL(closuresUrl(route)).searchParams.get('geometry')).toMatch(/^7\.99\d,46\.59\d,8\.02\d,46\.60\d$/);
});
