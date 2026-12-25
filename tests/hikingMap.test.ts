import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { existsSync, readFileSync } from 'fs';
import { describe, expect, test } from 'vitest';
import { dimmed, hikingMap } from '../src/lib/hikingMap';

const FILES = 'https://example.org/map';
const TILES = 'https://example.org/tiles';

describe.each([['bright', 1], ['dimmed', 0.65]])('our own map, %s', (_, light) => {
  const style = hikingMap(FILES, TILES, light);
  test('is valid', () => {
    expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
    expect(new Set(style.layers.map((l) => l.id)).size).toBe(style.layers.length);
  });
  test('uses every service, and only symbols and letters that exist', () => {
    const used = new Set(style.layers.map((l) => ('source' in l ? l.source : null)));
    for (const source of Object.keys(style.sources)) expect(used).toContain(source);
    for (const file of ['symbols', 'symbols@2x']) {
      const symbols = JSON.parse(readFileSync(`public/map/${file}.json`, 'utf8'));
      for (const l of style.layers) {
        const image = l.type === 'symbol' ? l.layout?.['icon-image'] : l.type === 'fill' ? l.paint?.['fill-pattern'] : undefined;
        if (image) expect(symbols).toHaveProperty(image as string);
      }
    }
    for (const l of style.layers) {
      if (l.type !== 'symbol' || !l.layout?.['text-font']) continue;
      for (const range of ['0-255', '256-511', '8192-8447']) expect(existsSync(`public/map/letters/${(l.layout['text-font'] as string[]).join()}/${range}.pbf`)).toBe(true);
    }
  });
});

test('works without our own tiles', () => {
  const style = hikingMap(FILES, '', 1);
  expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
  expect(JSON.stringify(style)).not.toContain('alps"');
  expect(hikingMap(FILES, TILES, 1).sources.alps).toMatchObject({ tiles: ['https://example.org/tiles/{z}/{x}/{y}.pbf'] });
});

test('dimming makes colors darker and keeps their form', () => {
  expect(dimmed('#ffffff', 0.5)).toBe('#808080');
  expect(dimmed('#0a84c4', 1)).toBe('#0a84c4');
});
