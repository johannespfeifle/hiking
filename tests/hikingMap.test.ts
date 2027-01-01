import { featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { existsSync, readFileSync } from 'fs';
import { describe, expect, test } from 'vitest';
import { blackMap } from '../src/lib/blackMap';
import { dimmed, hikingMap, NAMES, onlyIn } from '../src/lib/hikingMap';

const FILES = 'https://example.org/map';
const TILES = 'https://example.org/tiles';

describe.each([['bright', hikingMap, 1], ['dimmed', hikingMap, 0.65], ['black', blackMap, 1], ['black and dimmed', blackMap, 0.65]])('our own map, %s', (_, draw, light) => {
  const style = draw(FILES, TILES, light);
  test('is valid', () => {
    expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
    expect(new Set(style.layers.map((l) => l.id)).size).toBe(style.layers.length);
  });
  test('has a place for other layers below all names and above everything else', () => {
    const at = style.layers.findIndex((l) => l.id === NAMES);
    expect(style.layers.slice(at + 1).filter((l) => l.type !== 'symbol')).toEqual([]);
    expect(style.layers.slice(0, at).filter((l) => l.id.startsWith('name-'))).toEqual([]);
  });
  test('uses every service, and only symbols and letters that exist', () => {
    const used = new Set(style.layers.map((l) => ('source' in l ? l.source : null)));
    for (const source of Object.keys(style.sources)) expect(used).toContain(source);
    for (const file of ['symbols', 'symbols@2x']) {
      const symbols = JSON.parse(readFileSync(`public/map/${file}.json`, 'utf8'));
      for (const l of style.layers) {
        const image = l.type === 'symbol' ? l.layout?.['icon-image'] : l.type === 'fill' ? l.paint?.['fill-pattern'] : l.type === 'background' ? l.paint?.['background-pattern'] : undefined;
        if (image) expect(symbols).toHaveProperty(image as string);
      }
    }
    for (const l of style.layers) {
      if (l.type !== 'symbol' || !l.layout?.['text-font']) continue;
      for (const range of ['0-255', '256-511', '8192-8447']) expect(existsSync(`public/map/letters/${(l.layout['text-font'] as string[]).join()}/${range}.pbf`)).toBe(true);
    }
  });
});

describe('a saved map only asks the services that have something there', () => {
  const at = (lng: number, lat: number) => {
    const style = onlyIn(hikingMap(FILES, TILES, 1), [[lng - 0.02, lat - 0.02, lng + 0.02, lat + 0.02]]);
    expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
    return Object.keys(style.sources).filter((s) => s !== 'base' && s !== 'heights' && s !== 'alps');
  };
  test.each([
    ['Grindelwald', 8.04, 46.62, ['swiss', 'swissRock']],
    ['Garmisch', 11.1, 47.49, ['german', 'germanHeights', 'austrianHeights']],
    ['Chamonix', 6.87, 45.92, ['swiss', 'swissRock', 'frenchHeights']],
    ['Großglockner', 12.69, 47.07, ['austrianHeights']],
    ['Lyon', 4.84, 45.76, ['frenchHeights']],
  ])('%s', (_, lng, lat, services) => expect(at(lng, lat)).toEqual(services));
  test('everything for a hike across a border', () => {
    const style = hikingMap(FILES, TILES, 1);
    // All of these countries have contour lines of their own.
    const all = Object.keys(style.sources).filter((s) => s !== 'worldHeights');
    expect(Object.keys(onlyIn(style, [[9.5, 47.3, 9.8, 47.6], [6.8, 45.9, 6.9, 46]]).sources)).toEqual(all);
  });
});

describe('roads and railways have no gaps seen from further out', () => {
  const lines = hikingMap(FILES, TILES, 1).layers.filter((l) => l.type === 'line' && l.source === 'base' && l['source-layer'] === 'transportation');
  /** Solid lines that show this way on a map of this zoom. */
  const shown = (zoom: number, properties: Record<string, string>) =>
    lines.filter((l) => l.type === 'line' && !l.paint?.['line-dasharray'] && zoom >= l.minzoom! && zoom < l.maxzoom!
      && featureFilter(l.filter!, 'filter').filter({ zoom }, { type: 2, properties } as never)).map((l) => l.id);

  test.each([['motorway', 6], ['trunk', 7], ['primary', 7], ['secondary', 9], ['tertiary', 11]])('%s', (kind, first) => {
    for (let zoom = first; zoom < 12; zoom++) {
      const open = shown(zoom, { class: kind });
      expect(open.length).toBeGreaterThanOrEqual(2); // black edge and color
      for (const brunnel of ['tunnel', 'bridge']) expect(shown(zoom, { class: kind, brunnel })).toEqual(expect.arrayContaining(open));
    }
  });
  test('railways are dashed in tunnels at every zoom', () => {
    const dashed = lines.find((l) => l.id === 'rail-tunnel')!;
    expect(dashed).toMatchObject({ minzoom: 0, paint: { 'line-dasharray': expect.any(Array) } });
  });
  test('nothing where the data only has loose pieces', () => {
    expect(shown(5, { class: 'motorway' })).toEqual([]);
    expect(shown(6, { class: 'trunk' })).toEqual([]);
  });
  test('tunnels are only dashed from close by', () => expect(shown(13, { class: 'primary', brunnel: 'tunnel' })).toEqual([]));
});

test.each([hikingMap, blackMap])('works without our own tiles', (draw) => {
  const style = draw(FILES, '', 1);
  expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
  expect(JSON.stringify(style)).not.toContain('alps"');
  expect(hikingMap(FILES, TILES, 1).sources.alps).toMatchObject({ tiles: ['https://example.org/tiles/{z}/{x}/{y}.pbf'] });
});

test('dimming makes colors darker and keeps their form', () => {
  expect(dimmed('#ffffff', 0.5)).toBe('#808080');
  expect(dimmed('#0a84c4', 1)).toBe('#0a84c4');
});

describe('the black map', () => {
  const bright = hikingMap(FILES, TILES, 1);
  const black = blackMap(FILES, TILES, 1);
  const ids = black.layers.map((l) => l.id);
  test('shows every way, road, railway, lift, contour line and name of the hiking map', () => {
    const wanted = bright.layers.map((l) => l.id).filter((id) => /^(way|road|rail|lift|contour|name|water|border)/.test(id));
    expect(wanted.filter((id) => !ids.includes(id))).toEqual(['water-river', 'way-lane-german-edge', 'rail-siding']);
  });
  test('has no colors', () => {
    const colors = JSON.stringify(black.layers).match(/#[0-9a-f]{3,8}|rgba?\([^)]*\)/g)!;
    expect(colors.filter((c) => !/^#(..)\1\1(..)?$/.test(c))).toEqual([]);
  });
  test('does not load rocks', () => {
    expect(Object.keys(bright.sources).filter((s) => !(s in black.sources))).toEqual(['swissRock']);
  });
  test('only the ground and the light on the mountains are below the mesh', () => {
    expect(ids.slice(0, 3)).toEqual(['ground', 'shadow', 'mesh']);
  });
  test('paths are the brightest lines', () => {
    const tone = (id: string) => (black.layers.find((l) => l.id === id)!.paint as Record<string, string>)['line-color'];
    for (const id of ['way-path', 'way-path-swiss', 'way-path-alps']) expect(tone(id)).toBe('#ffffff');
    expect(black.layers.filter((l) => l.type === 'line' && l.paint?.['line-color'] === '#ffffff')).toHaveLength(3);
  });
  test('the black beside the ways is below all of them', () => {
    const last = ids.findLastIndex((id) => /^edge-way-/.test(id));
    expect(last).toBeLessThan(ids.findIndex((id) => /^way-/.test(id)));
    expect(ids.findIndex((id) => /^contour-(?!name)/.test(id))).toBeLessThan(ids.findIndex((id) => /^edge-way-/.test(id)));
  });
});
