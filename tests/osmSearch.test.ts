import { expect, test } from 'vitest';
import { osmSearchUrl, readOsmHit, readSureHit } from '../src/lib/osmSearch';

test('asks for the text as it is typed', () => {
  expect(osmSearchUrl('Kleine Scheidegg & Mönch')).toContain('&q=Kleine%20Scheidegg%20%26%20M%C3%B6nch');
  expect(osmSearchUrl('Faulhorn')).not.toContain('viewbox');
});

test('stays near a place if asked to', () => {
  const box = new URL(osmSearchUrl('Hut', { lat: 60, lng: 8, within: 1112 })).searchParams;
  expect(box.get('bounded')).toBe('1');
  // West, north, east, south. A degree of longitude is half as long at 60° north.
  expect(box.get('viewbox')).toBe('7.98000,60.01000,8.02000,59.99000');
});

test('reads the first hit', () => {
  expect(readOsmHit([{ lat: '46.6748', lon: '7.9991' }, { lat: '1', lon: '2' }])).toEqual({ lat: 46.6748, lng: 7.9991 });
});

test('finds nothing in empty or broken answers', () => {
  for (const answer of [[], null, {}, [{}], [{ lat: 'x', lon: '8' }]]) expect(readOsmHit(answer)).toBeNull();
});

test('takes a hit only if it is sure', () => {
  const near = { lat: 46.5, lng: 8 };
  const hit = (lat: number, category: string) => ({ lat: String(lat), lon: '8', category });
  expect(readSureHit([hit(46.51, 'natural')], near, 5000)).toEqual({ lat: 46.51, lng: 8 });
  // The best known lake wins, but nobody knows which branch of a bakery is meant.
  expect(readSureHit([hit(46.51, 'natural'), hit(46.53, 'natural')], near, 5000)).toEqual({ lat: 46.51, lng: 8 });
  expect(readSureHit([hit(46.51, 'shop'), hit(46.53, 'shop')], near, 5000)).toBeNull();
  expect(readSureHit([hit(46.51, 'shop'), hit(46.511, 'amenity')], near, 5000)).toEqual({ lat: 46.51, lng: 8 });
  expect(readSureHit([hit(46.51, 'highway')], near, 5000)).toBeNull();
  expect(readSureHit([hit(46.6, 'natural')], near, 5000)).toBeNull();
});
