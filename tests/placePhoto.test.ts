import { describe, expect, test } from 'vitest';
import { photoOf } from '../src/lib/satelliteMap';

const SIDE = 42;
/** Where the place is in the small picture, in points from its top left. */
function spotIn(place: { lat: number; lng: number }) {
  const { uri, size, left, top } = photoOf(place, SIDE);
  const [, z, a, b] = uri.match(/\/(\d+)\/(\d+)\/(\d+)(?:\.jpe?g)?$/)!.map(Number);
  const [x, y] = /mapsneu|agea/.test(uri) ? [b, a] : [a, b];
  const across = ((place.lng + 180) / 360) * 2 ** z - x;
  const down = ((1 - Math.asinh(Math.tan((place.lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z - y;
  return { z, uri, size, left, top, spot: [left + across * size, top + down * size] };
}

describe('the photo from above of a place', () => {
  test.each([
    ['Switzerland', { lat: 46.6696, lng: 8.0213 }, 'wmts.geo.admin.ch', 15], ['Austria', { lat: 47.27, lng: 11.4 }, 'mapsneu.wien.gv.at', 15],
    ['France', { lat: 45.92, lng: 6.87 }, 'data.geopf.fr', 15], ['Italy', { lat: 46.07, lng: 11.12 }, 'geoportale.agea.gov.it', 15],
    ['Germany', { lat: 47.49, lng: 11.1 }, 'tiles.versatiles.org', 15], ['only from space', { lat: 46.38, lng: 13.84 }, 'tiles.versatiles.org', 12],
  ])('%s', (_, place, host, zoom) => {
    const { uri, z, spot } = spotIn(place);
    expect(new URL(uri).hostname).toBe(host);
    expect(z).toBe(zoom);
    for (const p of spot) expect(p).toBeGreaterThanOrEqual(0);
    for (const p of spot) expect(p).toBeLessThanOrEqual(SIDE);
  });

  test('the services of the countries further away', () => {
    const at = (lat: number, lng: number) => decodeURIComponent(photoOf({ lat, lng }, SIDE).uri);
    expect(at(40.25, -5.29)).toMatch(/www\.ign\.es.*TILEMATRIX=15&TILEROW=12375&TILECOL=15902$/);
    expect(at(37.74, -119.54)).toMatch(/basemap\.nationalmap\.gov.*\/15\/12669\/5503$/);
    // Estonia counts the rows from the south.
    expect(at(57.714, 27.06)).toMatch(/tiles\.maaamet\.ee.*\/15\/18847\/22849\.jpg$/);
  });

  test('covers the whole square, wherever in the image the place is', () => {
    for (let i = 0; i < 60; i++) {
      const { size, left, top, spot } = spotIn({ lat: 46.6 + i * 0.0007, lng: 8 + i * 0.0011 });
      for (const at of [left, top]) {
        expect(at).toBeLessThanOrEqual(0);
        expect(at + size).toBeGreaterThanOrEqual(SIDE);
      }
      for (const p of spot) expect(p >= 0 && p <= SIDE).toBe(true);
    }
  });

  test('a service with a box gets the one of the image', () => {
    const { uri } = photoOf({ lat: 46.5, lng: 10.72 }, SIDE);
    const [west, south, east, north] = new URL(uri).searchParams.get('BBOX')!.split(',').map(Number);
    const x = (10.72 * 20037508.34) / 180;
    expect(west).toBeLessThan(x);
    expect(east).toBeGreaterThan(x);
    expect(north - south).toBeCloseTo(east - west, 3);
    expect(uri).not.toContain('{');
  });
});
