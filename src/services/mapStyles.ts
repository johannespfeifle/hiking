import type { StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import { blackMap } from '../lib/blackMap';
import { hikingMap, namesFromHere, NO_FADING, withServices } from '../lib/hikingMap';
import { photosToSave } from '../lib/photos';
import { COUNTRIES, officialMap, officialToSave, OPEN_TOPO } from '../lib/officialMaps';
import { background, raster, satelliteMap, SWISS, swiss } from '../lib/satelliteMap';
import { mapFiles, mapTiles } from './mapFiles';

/** Dimming saves energy, since bright pixels cost the most on OLED screens. */
const BRIGHTNESS = 0.65;

/** Maps with a style of ours. The others belong to a service and cannot be saved. */
export type OwnStyle = 'hiking' | 'black' | 'official' | 'topo' | 'satellite';
export type Basemap = OwnStyle | 'street';
/** Drawn on the device, from the services of several countries. */
export const isDrawn = (map: Basemap) => map === 'hiking' || map === 'black';
export const BASEMAPS: Record<Basemap, { name: string; about: string; /** Only where the licence allows keeping map images. */ offline: boolean }> = {
  hiking: {
    name: 'Hiking map',
    about: 'Our own map, drawn like the Swiss national map. Contour lines every 20 m in Switzerland, Germany, Austria, France and Italy, every 50 m elsewhere',
    offline: true,
  },
  black: {
    name: 'Black map',
    about: 'The hiking map in white and grey on black, with mountains in fine pixels. It gives the least light, which saves battery, but is harder to read in the sun',
    offline: true,
  },
  official: {
    name: 'Official maps',
    about: `The topographic map of the country in view, drawn by its own survey: ${COUNTRIES.join(', ')}. OpenTopoMap elsewhere`,
    offline: true,
  },
  topo: { name: 'OpenTopoMap', about: 'Hiking map of the whole world', offline: false },
  satellite: {
    name: 'Satellite', about: 'Photos from above. Sharp in most of Europe, the USA, Japan, Taiwan and New South Wales, coarse elsewhere', offline: true,
  },
  street: { name: 'Street map', about: 'Towns and roads, whole world', offline: false },
};
/** Maps that may be saved on the phone and cover all of these points. */
export const mapsToSave = (points: { lat: number; lng: number }[]): OwnStyle[] => [
  'hiking', 'black',
  ...(officialToSave(points) ? (['official'] as const) : []),
  ...(photosToSave(points) !== null ? (['satellite'] as const) : []),
];
/** Our own map needs its files. Who builds the app from the public code without them still gets a map. */
const DEFAULT: Basemap = mapFiles ? 'hiking' : 'topo';
/** Until December 2026, each official map was a choice of its own. */
const OLD = ['swiss', 'austria', 'germany', 'france'];
export const toBasemap = (v: string | null): Basemap =>
  v !== null && OLD.includes(v) ? 'official' : v !== null && v in BASEMAPS ? (v as Basemap) : DEFAULT;

/** Off at first: a bright map is readable with less screen brightness, which saves more battery in daylight. */
export const isDim = (setting: string | null) => setting === 'on';

/** `whose`: photos to show, see `nextPhotos`, or official map, see `officialAt`. */
export function ownStyle(map: OwnStyle, dim: boolean, whose: string): StyleSpecification {
  const light = dim ? BRIGHTNESS : 1;
  if (map === 'hiking') return hikingMap(mapFiles, mapTiles, light);
  if (map === 'black') return blackMap(mapFiles, mapTiles, light);
  if (map === 'satellite') return satelliteMap(whose, light);
  if (map === 'official') return officialMap(whose, light);
  return {
    version: 8,
    ...NO_FADING,
    sources: { base: { type: 'raster', tileSize: 256, ...OPEN_TOPO } },
    layers: [background(light), raster('base', light), namesFromHere],
  };
}

/** Made of what single countries offer, one at a time. */
const hasCountries = (map: Basemap) => map === 'satellite' || map === 'official';

const styles = new Map<string, StyleSpecification | string>();

/**
 * Always returns the same object for the same choice, so that the map is not loaded again. `services`: which services of single countries our
 * own map asks, null for all of them, see `nextServices`.
 */
export function mapStyle(basemap: Basemap, dim: boolean, whose: string, services: string | null): StyleSpecification | string {
  if (basemap === 'street') return `https://tiles.openfreemap.org/styles/${dim ? 'dark' : 'liberty'}`;
  // The black map shows no rocks, so it does not have to load again because of them.
  const asked = isDrawn(basemap) && services !== null ? services.split(' ').filter((s) => basemap === 'hiking' || s !== 'swissRock') : null;
  const key = JSON.stringify([basemap, dim, hasCountries(basemap) && whose, asked]);
  if (!styles.has(key)) {
    const style = ownStyle(basemap, dim, whose);
    styles.set(key, asked ? withServices(style, asked) : style);
  }
  return styles.get(key)!;
}

/** Extra layers. Each one means more images to load, so all are off at first. */
export const OVERLAYS = {
  trails: {
    name: 'Marked trails', about: 'Signposted long-distance and local trails, worldwide',
    tiles: ['https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png'], maxzoom: 17,
    attribution: '© Waymarked Trails (CC-BY-SA)', bounds: undefined,
  },
  swissTrails: {
    name: 'Swiss trails', about: 'Yellow, white-red-white and white-blue-white paths',
    tiles: [swiss('ch.swisstopo.swisstlm3d-wanderwege', 'png')], maxzoom: 18, attribution: '© swisstopo', bounds: SWISS,
  },
  winter: {
    name: 'Swiss winter trails', about: 'Prepared winter hiking trails',
    tiles: [swiss('ch.astra.winterwanderwege', 'png')], maxzoom: 17, attribution: '© ASTRA', bounds: SWISS,
  },
  snowshoe: {
    name: 'Swiss snowshoe trails', about: 'Signposted snowshoe routes',
    tiles: [swiss('ch.astra.schneeschuhwanderwege', 'png')], maxzoom: 17, attribution: '© ASTRA', bounds: SWISS,
  },
  slopes: {
    name: 'Swiss steep slopes', about: 'Slopes over 30°, for snow and avalanche terrain',
    tiles: [swiss('ch.swisstopo.hangneigung-ueber_30', 'png')], maxzoom: 17, attribution: '© swisstopo', bounds: SWISS,
  },
};
export type Overlay = keyof typeof OVERLAYS;
/** The setting that turns an extra layer on. */
export const overlaySetting = (key: Overlay) => (key === 'trails' ? 'trails' : `overlay/${key}`);
