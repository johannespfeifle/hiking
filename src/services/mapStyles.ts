import { Platform } from 'react-native';
import type { StyleSpecification } from '@maplibre/maplibre-gl-style-spec';

/** Dimming saves energy, since bright pixels cost the most on OLED screens. */
const BRIGHTNESS = 0.65;

interface Tiles {
  name: string;
  about: string;
  tiles: string[];
  maxzoom: number;
  attribution: string;
  /** Outside of this area nothing is requested. West, south, east, north. */
  bounds?: [number, number, number, number];
  /** Only where the licence allows keeping map images. */
  offline: boolean;
}

const SWISS: [number, number, number, number] = [5.9, 45.7, 10.6, 47.9];
const swiss = (layer: string, format: string) =>
  `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/3857/{z}/{x}/{y}.${format}`;

const RASTER = {
  topo: {
    name: 'OpenTopoMap', about: 'Hiking map of the whole world',
    tiles: ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
    maxzoom: 17, attribution: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)', offline: false,
  },
  swiss: {
    name: 'swisstopo', about: 'Official map of Switzerland, the best one there',
    tiles: [swiss('ch.swisstopo.pixelkarte-farbe', 'jpeg')],
    maxzoom: 18, attribution: '© swisstopo', bounds: SWISS, offline: true,
  },
  austria: {
    name: 'basemap.at', about: 'Official map of Austria',
    tiles: ['https://mapsneu.wien.gv.at/basemap/geolandbasemap/normal/google3857/{z}/{y}/{x}.png'],
    maxzoom: 18, attribution: '© basemap.at (CC BY 4.0)', bounds: [9.4, 46.3, 17.2, 49.1], offline: true,
  },
  germany: {
    name: 'basemap.de', about: 'Official map of Germany',
    tiles: ['https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/{z}/{y}/{x}.png'],
    maxzoom: 18, attribution: '© basemap.de / BKG (CC BY 4.0)', bounds: [5.8, 47.2, 15.1, 55.1], offline: true,
  },
  france: {
    name: 'Plan IGN', about: 'Official map of France',
    tiles: ['https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}'],
    maxzoom: 18, attribution: '© IGN', bounds: [-5.3, 41.2, 9.7, 51.2], offline: true,
  },
} satisfies Record<string, Tiles>;

export type RasterMap = keyof typeof RASTER;
export type Basemap = RasterMap | 'street';
export const BASEMAPS: Record<Basemap, Pick<Tiles, 'name' | 'about' | 'offline' | 'bounds'>> = {
  ...RASTER,
  street: { name: 'Street map', about: 'Towns and roads, whole world', offline: false },
};
/** Maps that may be saved on the phone and cover all of these points. */
export const mapsToSave = (points: { lat: number; lng: number }[]) =>
  (Object.keys(RASTER) as RasterMap[]).filter((key) => {
    const { offline, bounds: b }: Tiles = RASTER[key];
    return offline && (!b || points.every((p) => p.lng >= b[0] && p.lat >= b[1] && p.lng <= b[2] && p.lat <= b[3]));
  });
export const toBasemap = (v: string | null): Basemap => (v !== null && v in BASEMAPS ? (v as Basemap) : 'topo');

/** Dimming saves battery, so it is on unless turned off. In the browser it is the other way round. */
export const isDim = (setting: string | null) => (setting === null ? Platform.OS !== 'web' : setting !== 'off');

export function rasterStyle(map: RasterMap, dim: boolean): StyleSpecification {
  const { tiles, maxzoom, attribution, bounds }: Tiles = RASTER[map];
  return {
    version: 8,
    sources: { base: { type: 'raster', tiles, tileSize: 256, maxzoom, attribution, ...(bounds && { bounds }) } },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': dim ? '#000' : '#e4e4e4' } },
      {
        id: 'base', type: 'raster', source: 'base',
        paint: { 'raster-brightness-max': dim ? BRIGHTNESS : 1, 'raster-fade-duration': 0 },
      },
    ],
  };
}

const styles = new Map<string, StyleSpecification | string>();

/** Always returns the same object for the same choice, so that the map is not loaded again. */
export function mapStyle(basemap: Basemap, dim: boolean): StyleSpecification | string {
  if (basemap === 'street') return `https://tiles.openfreemap.org/styles/${dim ? 'dark' : 'liberty'}`;
  const key = `${basemap}/${dim}`;
  if (!styles.has(key)) styles.set(key, rasterStyle(basemap, dim));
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
