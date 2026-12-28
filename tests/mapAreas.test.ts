import { describe, expect, test } from 'vitest';
import { hikingMap, withServices } from '../src/lib/hikingMap';
import { isLocal, nextServices, servicesIn } from '../src/lib/mapAreas';
import type { Box } from '../src/lib/tiles';

/** What a phone shows from close by. */
const around = (lng: number, lat: number): Box => [lng - 0.01, lat - 0.015, lng + 0.01, lat + 0.015];
const INTERLAKEN = around(7.86, 46.68);
const ZURICH = around(8.54, 47.37);
const GARMISCH = around(11.1, 47.49);
const BREGENZ = around(9.75, 47.5);

describe('only services that have something there', () => {
  test.each([
    ['Interlaken', INTERLAKEN, ['swiss', 'swissRock']],
    ['Zürich, not far from Germany', ZURICH, ['swiss', 'swissRock']],
    ['Vaduz', around(9.52, 47.14), ['swiss', 'swissRock', 'austrianHeights']],
    ['Ellwangen', around(10.13, 48.96), ['german', 'germanHeights']],
    ['Garmisch, with rocks of ours', GARMISCH, ['german', 'germanHeights', 'alps']],
    ['Cortina', around(12.14, 46.54), ['alps']],
    ['Palermo', around(13.35, 38.15), ['alps']],
    ['Chamonix, with rocks from swisstopo', around(6.87, 45.92), ['swissRock', 'frenchHeights', 'alps']],
    ['Oslo', around(10.75, 59.9), []],
  ])('%s', (_, box, services) => expect(servicesIn(box)).toEqual(expect.arrayContaining(services)));
  test.each([
    ['Interlaken', INTERLAKEN, 2], ['Zürich', ZURICH, 2], ['Ellwangen', around(10.13, 48.96), 2], ['Cortina', around(12.14, 46.54), 1], ['Oslo', around(10.75, 59.9), 0],
  ])('and no others: %s', (_, box, count) => expect(servicesIn(box)).toHaveLength(count));
  test('a country that fills the whole view, and one that is only a part of it', () => {
    expect(servicesIn([7.9, 46.7, 8, 46.8])).toEqual(['swiss', 'swissRock']);
    expect(servicesIn([-10, 35, 25, 60])).toHaveLength(7);
  });
  test('every source with an area of its own is known', () => {
    const { sources } = hikingMap('https://example.org', 'https://example.org', 1);
    for (const [name, s] of Object.entries(sources)) expect([name, isLocal(name)]).toEqual([name, 'bounds' in s]);
  });
});

describe('the map is loaded again as rarely as possible', () => {
  test('nothing changes from far away', () => {
    expect(nextServices(null, GARMISCH, 11.9)).toBeNull();
    expect(nextServices('swiss swissRock', GARMISCH, 8)).toBe('swiss swissRock');
  });
  test('the first look chooses, another country adds its own', () => {
    expect(nextServices(null, INTERLAKEN, 13)).toBe('swiss swissRock');
    expect(nextServices('swiss swissRock', GARMISCH, 13)).toBe('german germanHeights alps');
  });
  test('not again and again along a border', () => {
    const both = nextServices('swiss swissRock', BREGENZ, 13)!;
    expect(both.split(' ')).toEqual(expect.arrayContaining(['swiss', 'german', 'austrianHeights']));
    for (const lng of [9.55, 9.65, 9.75, 9.85, 9.75, 9.6]) expect(nextServices(both, around(lng, 47.48), 14)).toBe(both);
  });
  test('what is far away goes', () => expect(nextServices('swiss swissRock german germanHeights', INTERLAKEN, 13)).toBe('swiss swissRock'));
  test('a place without any service', () => {
    const none = nextServices(null, around(10.75, 59.9), 13);
    expect(none).toBe('');
    expect(nextServices(none, around(10.76, 59.9), 13)).toBe('');
  });
});

test('the rest of the map stays', () => {
  const style = hikingMap('https://example.org', 'https://example.org', 1);
  const some = withServices(style, ['swiss']);
  expect(Object.keys(some.sources)).toEqual(['base', 'heights', 'swiss']);
  expect(some.layers.filter((l) => 'source' in l && l.source === 'base')).toEqual(style.layers.filter((l) => 'source' in l && l.source === 'base'));
  expect(some.layers.some((l) => l.id === 'contour-swiss-100')).toBe(true);
  expect(some.layers.some((l) => l.id === 'rock-swiss')).toBe(false);
  // Fading in names would draw the whole map several times more.
  expect(some.transition).toEqual({ duration: 0, delay: 0 });
});
