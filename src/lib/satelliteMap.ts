import type { BackgroundLayerSpecification, RasterLayerSpecification, StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import { namesFromHere, NO_FADING } from './hikingMap';
import { areaAt, isItaly, SHARP_ZOOM, type PhotoArea } from './photos';
import { worldX, worldY } from './tiles';

/** West, south, east, north. */
type Bounds = [number, number, number, number];
export const SWISS: Bounds = [5.9, 45.7, 10.6, 47.9];
export const AUSTRIA: Bounds = [9.4, 46.3, 17.2, 49.1];
export const FRANCE: Bounds = [-5.3, 41.2, 9.7, 51.2];
export const swiss = (layer: string, format: string) =>
  `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/3857/{z}/{x}/{y}.${format}`;

interface Photos {
  tiles: string[];
  attribution: string;
  maxzoom: number;
  tileSize: number;
  /** Outside of this area nothing is requested. */
  bounds?: Bounds;
}
/**
 * Seen from far away, and everywhere no country gives us its photos directly. It has those of many countries in one map. A free service of one
 * person, who asks to load no large areas in advance: so it is not saved on the phone, apart from the few images seen from far away.
 */
const VERSATILES: Photos = {
  tiles: ['https://tiles.versatiles.org/tiles/satellite-raster/{z}/{x}/{y}'],
  attribution: '<a href="https://versatiles.org/sources/">VersaTiles sources</a>',
  maxzoom: 17, tileSize: 512,
};
/** What there is of the whole world, with 10 m per pixel. Beyond it, the server has only errors outside of the areas in `lib/photos.ts`. */
const WORLD_ZOOM = 12;
/** Italy, of one of the three years. Its photos end where the ones of another year begin. */
const agea = (year: number): Photos => ({
  tiles: [`https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_${year}/ImageServer/tile/{z}/{y}/{x}`],
  attribution: '© AGEA (CC BY 4.0)', maxzoom: 18, tileSize: 256,
});
/** Sharp photos from planes. Outside of the country they are white, apart from Italy. */
const PHOTOS: Record<PhotoArea, Photos> = {
  swiss: { tiles: [swiss('ch.swisstopo.swissimage', 'jpeg')], attribution: '© swisstopo', bounds: SWISS, maxzoom: 18, tileSize: 256 },
  austria: {
    tiles: ['https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg'],
    attribution: '© basemap.at (CC BY 4.0)', bounds: AUSTRIA, maxzoom: 18, tileSize: 256,
  },
  southTyrol: {
    tiles: ['https://geoservices.buergernetz.bz.it/mapproxy/p_bz-Orthoimagery/wms?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=Aerial-2023-RGB&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&FORMAT=image/jpeg&WIDTH=256&HEIGHT=256'],
    attribution: '© Autonome Provinz Bozen – Südtirol (CC BY 4.0)', maxzoom: 18, tileSize: 256,
  },
  france: {
    tiles: ['https://data.geopf.fr/tms/1.0.0/ORTHOIMAGERY.ORTHOPHOTOS/{z}/{x}/{y}.jpeg'],
    attribution: '© IGN', bounds: FRANCE, maxzoom: 18, tileSize: 256,
  },
  italy2022: agea(2022), italy2023: agea(2023), italy2024: agea(2024),
  others: VERSATILES,
};

/** Half of the way around the world in the projection of these maps, in metres. */
const HALF = 20037508.342789244;
/** So close that a lake or a hut with its surroundings fills the small picture of a place. */
const PLACE_ZOOM = 15;

/**
 * One image with this place, and how to lay it into a square of `side` points so that the place is in its middle, or near it at the edge of the image.
 * All show the same width of about 400 m, only where there are none but the photos from space it is 3 km.
 */
export function photoOf({ lat, lng }: { lat: number; lng: number }, side: number) {
  const area = areaAt([lng, lat]);
  const zoom = area ? PLACE_ZOOM : WORLD_ZOOM;
  const [across, down] = [worldX(lng) * 2 ** zoom, worldY(lat) * 2 ** zoom];
  const [x, y] = [Math.floor(across), Math.floor(down)];
  const metres = (2 * HALF) / 2 ** zoom;
  const [west, north] = [x * metres - HALF, HALF - y * metres];
  const box = [west, north - metres, west + metres, north].join(',');
  const parts: Record<string, string> = { '{z}': `${zoom}`, '{x}': `${x}`, '{y}': `${y}`, '{bbox-epsg-3857}': box };
  const uri = Object.entries(parts).reduce((url, [part, value]) => url.replace(part, value), PHOTOS[area ?? 'others'].tiles[0]);
  const size = side * 2;
  const move = (inside: number) => -Math.min(size - side, Math.max(0, inside * size - side / 2));
  return { uri, size, left: move(across - x), top: move(down - y) };
}

/** `light`: 1 is full, less is darker. */
export const background = (light: number): BackgroundLayerSpecification => ({
  id: 'background', type: 'background', paint: { 'background-color': light < 1 ? '#000' : '#e4e4e4' },
});
export const raster = (id: string, light: number, zooms: { minzoom?: number; maxzoom?: number } = {}): RasterLayerSpecification => ({
  id, type: 'raster', source: id, ...zooms, paint: { 'raster-brightness-max': light, 'raster-fade-duration': 0 },
});

/** From far away and from close by, only one of the two is visible, so only that one is loaded. */
export function satelliteMap(photos: string, light: number): StyleSpecification {
  const near = photos.split(' ').filter((key): key is PhotoArea => key !== '' && key !== 'others');
  const style = (sources: Record<string, Photos>, layers: RasterLayerSpecification[]): StyleSpecification => ({
    version: 8,
    ...NO_FADING,
    sources: Object.fromEntries(Object.entries(sources).map(([id, s]) => [id, { type: 'raster', ...s }])),
    layers: [background(light), ...layers, namesFromHere],
  });
  if (near.length === 0) return style({ base: { ...VERSATILES, maxzoom: photos ? VERSATILES.maxzoom : WORLD_ZOOM } }, [raster('base', light)]);
  // Italy has gaps between the years and at the border, where the images from space show through. That is one image for several screens.
  const [far, zooms] = isItaly(photos) ? [WORLD_ZOOM, {}] : [SHARP_ZOOM, { maxzoom: SHARP_ZOOM }];
  return style(
    { far: { ...VERSATILES, maxzoom: far }, ...Object.fromEntries(near.map((key) => [key, { ...PHOTOS[key], minzoom: SHARP_ZOOM }])) },
    [raster('far', light, zooms), ...near.map((key) => raster(key, light, { minzoom: SHARP_ZOOM }))],
  );
}
