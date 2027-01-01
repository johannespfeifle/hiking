import { expect, test } from 'vitest';
import { distance } from '../src/lib/geo';
import { scaleFor, scaleText } from '../src/lib/scale';

/** Where a point lies on the flat map, in screen points from the equator. */
const y = (lat: number, zoom: number) => (Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 256 * 2 ** zoom;
/** What is so many screen points further north. */
const north = (lat: number, zoom: number, points: number) =>
  (Math.atan(Math.sinh(((y(lat, zoom) + points) / (256 * 2 ** zoom)) * Math.PI)) * 180) / Math.PI;

test('the line of the scale is as long as it says, and never too long or too short to read', () => {
  for (const lat of [-44, 0, 28.3, 46.65, 69]) {
    for (let zoom = 7; zoom <= 18; zoom += 0.37) {
      const { metres, size } = scaleFor(zoom, lat, 90);
      const real = distance({ lat, lng: 8 }, { lat: north(lat, zoom, size), lng: 8 });
      expect(Math.abs(real / metres - 1), `${metres} m at ${lat}, zoom ${zoom}`).toBeLessThan(0.02);
      expect(size).toBeLessThanOrEqual(90);
      expect(size).toBeGreaterThanOrEqual(36);
      expect(`${metres}`).toMatch(/^[125]0*$/);
    }
  }
});

test('a scale in kilometres has no zeros after the point', () => {
  expect([20, 500, 1000, 50_000].map(scaleText)).toEqual(['20 m', '500 m', '1 km', '50 km']);
});
