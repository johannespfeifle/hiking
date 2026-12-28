import type { BackgroundLayerSpecification, RasterLayerSpecification, StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import { blackMap } from '../lib/blackMap';
import { hikingMap, namesFromHere, NO_FADING, withServices } from '../lib/hikingMap';
import { photoAreaOf, type PhotoArea } from '../lib/photos';
import { mapFiles, mapTiles } from './mapFiles';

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

type Photos = Pick<Tiles, 'tiles' | 'attribution' | 'bounds'>;
/** Seen from far away, and where no country offers better ones. The newer years may not be used in every app. */
const WORLD: Photos = {
  tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'],
  attribution:
    '<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016, CC BY 4.0)',
};
/** One pixel is 10 m, so more zoom would only load larger images of the same. */
const WORLD_ZOOM = 13;
/** Sharp photos from planes. Outside of the country they are white. */
const COUNTRY: Record<PhotoArea, Photos> = {
  swiss: { tiles: [swiss('ch.swisstopo.swissimage', 'jpeg')], attribution: '© swisstopo', bounds: SWISS },
  austria: {
    tiles: ['https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg'],
    attribution: '© basemap.at (CC BY 4.0)', bounds: RASTER.austria.bounds,
  },
  southTyrol: {
    tiles: ['https://geoservices.buergernetz.bz.it/mapproxy/p_bz-Orthoimagery/wms?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=Aerial-2023-RGB&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&FORMAT=image/jpeg&WIDTH=256&HEIGHT=256'],
    attribution: '© Autonome Provinz Bozen – Südtirol (CC BY 4.0)',
  },
  france: { tiles: ['https://data.geopf.fr/tms/1.0.0/ORTHOIMAGERY.ORTHOPHOTOS/{z}/{x}/{y}.jpeg'], attribution: '© IGN', bounds: RASTER.france.bounds },
};
/** From this zoom on, the photos of the country are shown instead of the ones of the world. */
const SHARP_ZOOM = 10;

type RasterMap = keyof typeof RASTER | 'satellite';
/** Maps with a style of ours. The others belong to a service and cannot be saved. */
export type OwnStyle = RasterMap | 'hiking' | 'black';
export type Basemap = OwnStyle | 'street';
/** Drawn on the device, from the services of several countries. */
export const isDrawn = (map: Basemap) => map === 'hiking' || map === 'black';
export const BASEMAPS: Record<Basemap, Pick<Tiles, 'name' | 'about' | 'offline' | 'bounds'>> = {
  hiking: {
    name: 'Hiking map',
    about: 'Our own map, drawn like the Swiss national map. Contour lines in Switzerland, Germany, Austria, France and Italy',
    offline: true,
  },
  black: {
    name: 'Black map',
    about: 'The hiking map in white and grey on black, with mountains in fine pixels. It gives the least light, which saves battery, but is harder to read in the sun',
    offline: true,
  },
  ...RASTER,
  satellite: {
    name: 'Satellite', about: 'Photos from above. Sharp in Switzerland, Austria, South Tyrol and France, coarse elsewhere', offline: true,
  },
  street: { name: 'Street map', about: 'Towns and roads, whole world', offline: false },
};
/** Maps that may be saved on the phone and cover all of these points. */
export const mapsToSave = (points: { lat: number; lng: number }[]): OwnStyle[] => [
  'hiking', 'black',
  ...(Object.keys(RASTER) as (keyof typeof RASTER)[]).filter((key) => {
    const { offline, bounds: b }: Tiles = RASTER[key];
    return offline && (!b || points.every((p) => p.lng >= b[0] && p.lat >= b[1] && p.lng <= b[2] && p.lat <= b[3]));
  }),
  ...(photoAreaOf(points) ? (['satellite'] as const) : []),
];
/** Our own map needs its files. Who builds the app from the public code without them still gets a map. */
const DEFAULT: Basemap = mapFiles ? 'hiking' : 'topo';
export const toBasemap = (v: string | null): Basemap => (v !== null && v in BASEMAPS ? (v as Basemap) : DEFAULT);

/** Off at first: a bright map is readable with less screen brightness, which saves more battery in daylight. */
export const isDim = (setting: string | null) => setting === 'on';

const background = (dim: boolean): BackgroundLayerSpecification => ({
  id: 'background', type: 'background', paint: { 'background-color': dim ? '#000' : '#e4e4e4' },
});
const raster = (id: string, dim: boolean, zooms: { minzoom?: number; maxzoom?: number } = {}): RasterLayerSpecification => ({
  id, type: 'raster', source: id, ...zooms,
  paint: { 'raster-brightness-max': dim ? BRIGHTNESS : 1, 'raster-fade-duration': 0 },
});

/** The photos of the world are very dark, twice as much as those of the countries. */
const world = (id: string, dim: boolean, zooms?: { maxzoom: number }): RasterLayerSpecification => {
  const layer = raster(id, dim, zooms);
  return dim ? layer : { ...layer, paint: { ...layer.paint, 'raster-brightness-min': 0.2, 'raster-saturation': 0.25 } };
};

/** At any zoom only one of the two sources is visible, so only that one is loaded. */
function satelliteStyle(area: PhotoArea | null, dim: boolean): StyleSpecification {
  const source = { ...WORLD, type: 'raster', tileSize: 256 } as const;
  if (!area) return { version: 8, ...NO_FADING, sources: { base: { ...source, maxzoom: WORLD_ZOOM } }, layers: [background(dim), world('base', dim), namesFromHere] };
  return {
    version: 8,
    ...NO_FADING,
    sources: {
      far: { ...source, maxzoom: SHARP_ZOOM },
      base: { ...COUNTRY[area], type: 'raster', tileSize: 256, minzoom: SHARP_ZOOM, maxzoom: 18 },
    },
    layers: [background(dim), world('far', dim, { maxzoom: SHARP_ZOOM }), raster('base', dim, { minzoom: SHARP_ZOOM }), namesFromHere],
  };
}

/** `area`: whose photos to show, if the map is made of photos. */
export function ownStyle(map: OwnStyle, dim: boolean, area: PhotoArea | null): StyleSpecification {
  if (map === 'hiking') return hikingMap(mapFiles, mapTiles, dim ? BRIGHTNESS : 1);
  if (map === 'black') return blackMap(mapFiles, mapTiles, dim ? BRIGHTNESS : 1);
  if (map === 'satellite') return satelliteStyle(area, dim);
  const { tiles, maxzoom, attribution, bounds }: Tiles = RASTER[map];
  return {
    version: 8,
    ...NO_FADING,
    sources: { base: { type: 'raster', tiles, tileSize: 256, maxzoom, attribution, ...(bounds && { bounds }) } },
    layers: [background(dim), raster('base', dim), namesFromHere],
  };
}

const styles = new Map<string, StyleSpecification | string>();

/**
 * Always returns the same object for the same choice, so that the map is not loaded again. `services`: which services of single countries our
 * own map asks, null for all of them, see `nextServices`.
 */
export function mapStyle(basemap: Basemap, dim: boolean, area: PhotoArea | null, services: string | null): StyleSpecification | string {
  if (basemap === 'street') return `https://tiles.openfreemap.org/styles/${dim ? 'dark' : 'liberty'}`;
  // The black map shows no rocks, so it does not have to load again because of them.
  const asked = isDrawn(basemap) && services !== null ? services.split(' ').filter((s) => basemap === 'hiking' || s !== 'swissRock') : null;
  const key = JSON.stringify([basemap, dim, basemap === 'satellite' && area, asked]);
  if (!styles.has(key)) {
    const style = ownStyle(basemap, dim, area);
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
