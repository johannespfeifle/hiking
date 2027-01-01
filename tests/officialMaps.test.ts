import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, test } from 'vitest';
import { OFFICIAL, officialAt, officialMap, officialToSave, type OfficialArea } from '../src/lib/officialMaps';
import type { LngLat } from '../src/lib/types';

describe('the official map comes from the country in the middle of the map', () => {
  test.each<[string, LngLat, OfficialArea | '']>([
    ['Grindelwald', [8.05, 46.65], 'swiss'], ['Vaduz', [9.52, 47.14], 'swiss'], ['Innsbruck', [11.4, 47.27], 'austria'],
    ['Garmisch', [11.1, 47.49], 'bavaria'], ['Feldberg', [8.0, 47.87], 'badenWuerttemberg'], ['Ellwangen', [10.13, 48.96], 'badenWuerttemberg'],
    ['Brocken', [10.62, 51.8], 'germany'], ['Chamonix', [6.87, 45.92], 'france'], ['Corsica', [9.1, 42.2], 'france'],
    ['Réunion', [55.48, -21.09], 'franceOverseas'], ['Martinique', [-61.1, 14.7], 'franceOverseas'], ['middle of the Atlantic', [-35, 40], ''],
    ['Aneto', [0.655, 42.63], 'spain'], ['Teide', [-16.64, 28.27], 'spain'], ['Dochamps', [5.6, 50.24], 'belgium'], ['Hoge Veluwe', [5.85, 52.08], 'netherlands'],
    ['Pec pod Sněžkou', [15.73, 50.69], 'czechia'], ['Velebit', [15.45, 44.36], 'croatia'], ['Jotunheimen', [8.8, 61.49], 'norway'], ['Suur Munamägi', [27.06, 57.71], 'estonia'],
    ['Yosemite', [-119.56, 37.74], 'usa'], ['Denali', [-151, 63.07], 'usa'], ['Hawaii', [-155.47, 19.82], 'usa'], ['Banff', [-116.22, 51.41], 'canada'],
    ['Japanese Alps', [137.65, 36.29], 'japan'], ['Yushan', [120.96, 23.47], 'taiwan'], ['Lamington', [153.13, -28.2], 'queensland'], ['Kosciuszko', [148.3, -36.43], 'newSouthWales'],
    ['Cradle Mountain', [145.95, -41.68], 'tasmania'], ['Svalbard', [15.6, 78.22], ''], ['Patagonia', [-72.9, -49.33], ''], ['Nepal', [86.7, 27.8], ''],
  ])('%s', (_, at, area) => expect(officialAt(at)).toBe(area));
});

describe('an official map to save for a route', () => {
  const save = (...at: LngLat[]) => officialToSave(at.map(([lng, lat]) => ({ lng, lat })));
  test('within one area', () => expect(save([11.1, 47.49], [11.3, 47.5])).toBe('bavaria'));
  test('not from the Black Forest to Bavaria, and not without points', () => {
    expect(save([8.0, 47.87], [11.1, 47.49])).not.toBe('bavaria');
    expect(save([8.05, 46.65], [11.4, 47.27])).toBeNull();
    expect(save()).toBeNull();
  });
  test('only where its licence allows that', () => {
    expect(save([8.8, 61.49])).toBe('norway');
    expect(save([137.65, 36.29])).toBeNull();
  });
});

describe('each official map', () => {
  const areas = ['', ...Object.keys(OFFICIAL)];
  test.each(areas)('"%s" is a valid style', (area) => expect(validateStyleMin(officialMap(area, 1))).toEqual([]));
  test.each(areas)('"%s" shows exactly one image at any zoom, and loads no other', (area) => {
    const { layers, sources } = officialMap(area, 1);
    for (let zoom = 0; zoom <= 20; zoom += 0.25) {
      const seen = layers.flatMap((l) => (l.type === 'raster' && zoom >= (l.minzoom ?? 0) && zoom < (l.maxzoom ?? 24) ? [l.source] : []));
      expect(seen, `zoom ${zoom}`).toHaveLength(1);
      // Images of 256 px are taken from the nearest zoom, one deeper than the map counts.
      const source = sources[seen[0]] as { minzoom?: number };
      expect(Math.round(zoom + 1), `zoom ${zoom}`).toBeGreaterThanOrEqual(source.minzoom ?? 0);
    }
  });
});
