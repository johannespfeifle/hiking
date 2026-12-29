import { describe, expect, test } from 'vitest';
import { nextPhotos, photosToSave } from '../src/lib/photos';
import { satelliteMap } from '../src/lib/satelliteMap';
import type { Box } from '../src/lib/tiles';
import type { LngLat } from '../src/lib/types';

/** What a phone shows from close by. */
const around = ([lng, lat]: LngLat): Box => [lng - 0.01, lat - 0.015, lng + 0.01, lat + 0.015];
const look = (at: LngLat, now = '', zoom = 14) => nextPhotos(now, at, around(at), zoom);
const TRENTO: LngLat = [11.12, 46.07];
const MARMOLADA: LngLat = [11.86, 46.435];
const FIRENZE: LngLat = [11.25, 43.77];

describe('photos come from the country in the middle of the map', () => {
  test.each<[string, LngLat, string]>([
    ['Grindelwald', [8.05, 46.65], 'swiss'], ['Vaduz', [9.52, 47.14], 'swiss'], ['Innsbruck', [11.4, 47.27], 'austria'],
    ['Martell', [10.72, 46.5], 'southTyrol'], ['Bolzano', [11.35, 46.5], 'southTyrol'], ['Chamonix', [6.87, 45.92], 'france'],
    ['Corsica', [9.1, 42.2], 'france'], ['Garmisch', [11.1, 47.49], 'others'], ['Ellwangen', [10.13, 48.96], 'others'],
    ['High Tatras', [20.09, 49.17], 'others'], ['Trento', TRENTO, 'italy2023'], ['Gran Paradiso', [7.28, 45.52], 'italy2024'],
    ['Cortina', [12.14, 46.54], 'italy2024'], ['Firenze', FIRENZE, 'italy2022'], ['Etna', [15, 37.75], 'italy2022'],
    // Only from space.
    ['Triglav', [13.84, 46.38], ''], ['Oslo', [10.75, 59.9], ''], ['Mallorca', [2.8, 39.8], ''], ['California', [-120, 38], ''],
  ])('%s', (_, at, photos) => expect(look(at)).toBe(photos));

  test('two years of Italy where their regions meet', () => expect(look(MARMOLADA)).toBe('italy2023 italy2024'));
  test('a hike back and forth over that border loads the map only once', () => {
    let now = look(TRENTO);
    const seen = [MARMOLADA, [11.75, 46.4], [11.95, 46.45], MARMOLADA].map((at) => (now = look(at as LngLat, now)));
    expect(new Set(seen)).toEqual(new Set(['italy2023 italy2024']));
    expect(look(FIRENZE, now)).toBe('italy2022');
  });
  test('from far away, and before the map is there, nothing is added', () => {
    expect(nextPhotos('', MARMOLADA, [9, 44, 14, 48], 7)).toBe('italy2023');
    expect(nextPhotos('italy2023 italy2024', MARMOLADA, [9, 44, 14, 48], 7)).toBe('italy2023 italy2024');
    expect(nextPhotos('', MARMOLADA, null, 14)).toBe('italy2023');
  });
});

describe('photos to save for a route', () => {
  const save = (...at: LngLat[]) => photosToSave(at.map(([lng, lat]) => ({ lng, lat })));
  test('from one country', () => expect(save([10.72, 46.5], [11.35, 46.5])).toBe('southTyrol'));
  test('from several years of Italy', () => {
    expect(save([10.72, 46.5], TRENTO)).toBe('italy2023');
    expect(save(TRENTO, MARMOLADA, [12.14, 46.54])).toBe('italy2023 italy2024');
  });
  test('not over a border, nowhere without sharp photos, and not from the server of one person', () => {
    expect(save([10.72, 46.5], [11.4, 47.27])).toBeNull();
    expect(save([13.84, 46.38])).toBeNull();
    expect(save([10.13, 48.96])).toBeNull();
    expect(save()).toBeNull();
  });
});

describe('the satellite map loads as little as possible', () => {
  const rasters = (photos: string, zoom: number) =>
    satelliteMap(photos, 1).layers
      .filter((l) => l.type === 'raster' && zoom >= (l.minzoom ?? 0) && zoom < (l.maxzoom ?? 24)).map((l) => 'source' in l && l.source);
  test.each([
    ['', ['base'], ['base']], ['others', ['base'], ['base']], ['swiss', ['far'], ['swiss']],
    // Below, one image covers several screens.
    ['italy2023', ['far'], ['far', 'italy2023']], ['italy2023 italy2024', ['far'], ['far', 'italy2023', 'italy2024']],
  ])('"%s"', (photos, far, near) => {
    expect(rasters(photos, 9)).toEqual(far);
    expect(rasters(photos, 14)).toEqual(near);
  });
  test('no sharp photos are asked for where there are none', () => {
    expect(satelliteMap('', 1).sources.base).toMatchObject({ maxzoom: 12 });
    expect(satelliteMap('others', 1).sources.base).toMatchObject({ maxzoom: 17 });
  });
});
