import { expect, test } from 'vitest';
import { distance } from '../src/lib/geo';
import { numbersOf, rulerFor } from '../src/lib/scale';

/** Where a point lies on the flat map, in screen points from the equator. */
const y = (lat: number, zoom: number) => (Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 256 * 2 ** zoom;
/** What is so many screen points further north. */
const north = (lat: number, zoom: number, points: number) => ({
  lat: (Math.atan(Math.sinh(((y(lat, zoom) + points) / (256 * 2 ** zoom)) * Math.PI)) * 180) / Math.PI, lng: 8,
});

test('the scale is as long as it says, fills its room, and has steps of round distances', () => {
  for (const room of [60, 120, 180, 320]) {
    for (const lat of [-44, 0, 28.3, 46.65, 69]) {
      for (let zoom = 7; zoom <= 18; zoom += 0.37) {
        const ruler = rulerFor(zoom, lat, room);
        const long = ruler.steps * ruler.size;
        const real = distance(north(lat, zoom, -long / 2), north(lat, zoom, long / 2));
        expect(Math.abs(real / (ruler.steps * ruler.metres) - 1), `${ruler.metres} m at ${lat}, zoom ${zoom}`).toBeLessThan(0.02);
        expect(long).toBeLessThanOrEqual(room);
        expect(long).toBeGreaterThan(room / 2);
        expect(`${ruler.metres}`).toMatch(/^[125]0*$/);
        if (room >= 125) expect(ruler.size).toBeGreaterThanOrEqual(50);
      }
    }
  }
});

test('only the last number has the unit, and there are fewer if they do not fit', () => {
  expect(numbersOf({ metres: 200, size: 60, steps: 3 })).toEqual(['0', '200', '400', '600 m']);
  expect(numbersOf({ metres: 1000, size: 90, steps: 2 })).toEqual(['0', '1', '2 km']);
  expect(numbersOf({ metres: 50_000, size: 30, steps: 3 })).toEqual(['0', '', '', '150 km']);
});
