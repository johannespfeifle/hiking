import { expect, test } from 'vitest';
import { photoArea, photoAreaOf } from '../src/lib/photos';

test('photos come from the country in the middle of the map', () => {
  expect(photoArea([8.05, 46.65])).toBe('swiss'); // Grindelwald
  expect(photoArea([9.52, 47.14])).toBe('swiss'); // Vaduz
  expect(photoArea([11.4, 47.27])).toBe('austria'); // Innsbruck
  expect(photoArea([10.72, 46.5])).toBe('southTyrol'); // Martell
  expect(photoArea([11.35, 46.5])).toBe('southTyrol'); // Bolzano
  expect(photoArea([6.87, 45.92])).toBe('france'); // Chamonix
  expect(photoArea([9.1, 42.2])).toBe('france'); // Corsica
  expect(photoArea([11.1, 47.49])).toBeNull(); // Garmisch
  expect(photoArea([11.12, 46.07])).toBeNull(); // Trento
  expect(photoArea([-120, 38])).toBeNull();
});

test('a route needs photos from one country', () => {
  const at = (lng: number, lat: number) => ({ lat, lng });
  expect(photoAreaOf([at(10.72, 46.5), at(11.35, 46.5)])).toBe('southTyrol');
  expect(photoAreaOf([at(10.72, 46.5), at(11.12, 46.07)])).toBeNull();
  expect(photoAreaOf([])).toBeNull();
});
