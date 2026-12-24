import { expect, test } from 'vitest';
import { osmSearchUrl, readOsmHit } from '../src/lib/osmSearch';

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
