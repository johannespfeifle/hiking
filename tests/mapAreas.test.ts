import { describe, expect, test } from 'vitest';
import { hikingMap, onlyIn, withServices } from '../src/lib/hikingMap';
import { isLocal, nextServices, servicesIn, WORLD_LINES } from '../src/lib/mapAreas';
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
    for (const [name, s] of Object.entries(sources)) expect([name, isLocal(name)]).toEqual([name, 'bounds' in s || name === WORLD_LINES]);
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
  test('a place without any country has the lines of the whole world', () => {
    const none = nextServices(null, around(10.75, 59.9), 13);
    expect(none).toBe(WORLD_LINES);
    expect(nextServices(none, around(10.76, 59.9), 13)).toBe(WORLD_LINES);
  });
});

describe('contour lines of the whole world, where no country has finer ones', () => {
  const lines = (now: string | null, lng: number, lat: number) => nextServices(now, around(lng, lat), 14)!;
  const FILES = 'https://example.org';
  const contours = (style: ReturnType<typeof hikingMap>) =>
    [...new Set(style.layers.filter((l) => l.id.startsWith('contour-')).map((l) => 'source' in l && l.source))];
  test.each([
    ['Triglav', 13.84, 46.38, true], ['High Tatras', 20.09, 49.17, true], ['Yosemite', -119.54, 37.74, true], ['Mount Cook', 170.14, -43.6, true],
    ['Interlaken', 7.86, 46.68, false], ['Vaduz', 9.52, 47.14, false], ['Garmisch', 11.1, 47.49, false], ['Cortina', 12.14, 46.54, false],
    ['Chamonix', 6.87, 45.92, false], ['Corsica', 9.1, 42.2, false], ['Etna', 15, 37.75, false], ['Innsbruck', 11.4, 47.27, false],
  ])('%s', (_, lng, lat, world) => expect(lines(null, lng, lat).split(' ').includes(WORLD_LINES)).toBe(world));
  test('never both kinds at once', () => {
    // On the ridge of the Pyrenees, in Spain, with France in view.
    const services = lines(null, 0.03, 42.67);
    expect(services.split(' ')).toEqual(expect.arrayContaining(['frenchHeights', WORLD_LINES]));
    expect(contours(withServices(hikingMap(FILES, FILES, 1), services.split(' ')))).toEqual([WORLD_LINES]);
    expect(contours(withServices(hikingMap(FILES, FILES, 1), ['swiss', 'alps']))).toEqual(['swiss', 'alps']);
  });
  test('the rocks and trails of a country stay beside them', () => {
    const { layers, sources } = withServices(hikingMap(FILES, FILES, 1), ['alps', 'frenchHeights', WORLD_LINES]);
    expect(layers.map((l) => l.id)).toEqual(expect.arrayContaining(['rock-alps', 'way-path-alps']));
    // Nobody is asked for lines that are not drawn.
    expect(sources).not.toHaveProperty('frenchHeights');
  });
  test('a walk along the border changes them only once', () => {
    // South to north over the border between Spain and France at Gavarnie, and back.
    const walk = [42.66, 42.68, 42.7, 42.71, 42.69, 42.67, 42.7, 42.71];
    let now = lines(null, -0.03, walk[0]);
    const seen = walk.map((lat) => (now = lines(now, -0.03, lat)));
    expect(new Set(seen).size).toBe(1);
    // Deep in France, its own ones are back.
    expect(lines(now, -0.03, 42.85).split(' ')).not.toContain(WORLD_LINES);
  });
  test('a saved map has all that can be shown there', () => {
    const saved = (lng: number, lat: number) => contours(onlyIn(hikingMap(FILES, FILES, 1), [around(lng, lat)]));
    expect(saved(-119.54, 37.74)).toEqual([WORLD_LINES]);
    expect(saved(-0.03, 42.7)).toEqual(expect.arrayContaining(['frenchHeights', WORLD_LINES]));
    expect(saved(7.86, 46.68)).toEqual(['swiss']);
    expect(saved(2.8, 45.1)).toEqual(['frenchHeights']);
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
