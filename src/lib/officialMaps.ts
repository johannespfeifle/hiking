import type { RasterLayerSpecification, StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import areas from '../../assets/official-areas.json';
import { grow, isInside } from './areas';
import { namesFromHere, NO_FADING } from './hikingMap';
import { background, raster, swiss } from './satelliteMap';
import type { Box } from './tiles';
import type { LngLat } from './types';

// One choice in the settings shows the topographic map of the country in the middle of the map, drawn by its own survey.

/** One scale of a map, by the zoom of its images of 256 px. The next one takes over where it ends. */
interface Sheet {
  tiles: string;
  from: number;
  to: number;
}
interface Official {
  /** Where it is from, for the settings. */
  country: string;
  attribution: string;
  sheets: Sheet[];
  /** Only where the licence was found and allows keeping map images. */
  offline: boolean;
  /** Its service does not let browsers use the images. */
  phoneOnly?: boolean;
}
const IN_BROWSER = typeof document !== 'undefined';

/** A service that draws any area it is asked for, as images like those of the others. */
const wms = (address: string, layer: string) =>
  `${address}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=${layer}&STYLES=&SRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/png`;
/** The maps 1:100,000, 1:50,000 and 1:25,000 of a German state. In between, their names would be too small to read. */
const german = (at: (scale: number) => string): Sheet[] => [
  { tiles: at(100), from: 12, to: 13 }, { tiles: at(50), from: 14, to: 14 }, { tiles: at(25), from: 15, to: 17 },
];
const DUTCH = (scale: number, from: number, to = from): Sheet =>
  ({ tiles: wms('https://service.pdok.nl/brt/topraster/wms/v1_0', `top${scale}raster`), from, to });
const CROATIAN = (scale: number, from: number, to: number): Sheet =>
  ({ tiles: wms('https://geoportal.dgu.hr/services/tk/wms', `TK${scale}`), from, to });
/** One address for all zooms, which already changes the scale by itself. */
const all = (tiles: string, from: number, to: number): Sheet[] => [{ tiles, from, to }];
/** The usual address of a server by Esri. */
const esri = (service: string) => `https://${service}/MapServer/tile/{z}/{y}/{x}`;
const IGN = 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';
const FRENCH: Omit<Official, 'country'> = { attribution: '© IGN', sheets: [{ tiles: IGN, from: 9, to: 18 }], offline: true };

/** The first area that holds a place counts, so parts of a country come before the whole. Areas: scripts/map/official_areas.py. */
export const OFFICIAL = {
  swiss: {
    country: 'Switzerland', attribution: '© swisstopo', offline: true,
    sheets: [{ tiles: swiss('ch.swisstopo.pixelkarte-farbe', 'jpeg'), from: 8, to: 18 }],
  },
  austria: {
    country: 'Austria', attribution: '© basemap.at (CC BY 4.0)', offline: true,
    sheets: [{ tiles: 'https://mapsneu.wien.gv.at/basemap/geolandbasemap/normal/google3857/{z}/{y}/{x}.png', from: 9, to: 18 }],
  },
  bavaria: {
    country: 'Bavaria', attribution: '© Bayerische Vermessungsverwaltung (CC BY 4.0)', offline: true,
    sheets: german((scale) => wms(`https://geoservices.bayern.de/od/wms/dtk/v1/dtk${scale}`, `by_dtk${scale}`)),
  },
  badenWuerttemberg: {
    country: 'Baden-Württemberg', attribution: '© LGL-BW (dl-de/by-2-0)', offline: true,
    sheets: german((scale) => wms(`https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DTK_${scale}_K_A`, `RDS_LY_DTK${scale}K_COL`)),
  },
  germany: {
    country: 'Germany', attribution: '© basemap.de / BKG (CC BY 4.0)', offline: true,
    sheets: [{
      tiles: 'https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/{z}/{y}/{x}.png',
      from: 10, to: 18,
    }],
  },
  france: { country: 'France', ...FRENCH },
  franceOverseas: { country: 'French islands', ...FRENCH },
  spain: {
    country: 'Spain', attribution: '© IGN España (CC BY 4.0 scne.es)', offline: true,
    sheets: all('https://www.ign.es/wmts/mapa-raster?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=MTN&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=GoogleMapsCompatible&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}', 9, 18),
  },
  belgium: {
    country: 'Belgium', attribution: '© NGI / IGN Belgium', offline: false,
    sheets: all('https://cartoweb.wmts.ngi.be/1.0.0/topo/default/3857/{z}/{y}/{x}.png', 9, 17),
  },
  netherlands: {
    country: 'Netherlands', attribution: '© Kadaster (CC0)', offline: true,
    sheets: [DUTCH(250, 10, 11), DUTCH(100, 12, 13), DUTCH(50, 14), DUTCH(25, 15, 17)],
  },
  czechia: {
    country: 'Czechia', attribution: '© ČÚZK (CC BY 4.0)', offline: true,
    sheets: all(esri('ags.cuzk.cz/arcgis1/rest/services/ZTM_WM'), 9, 18),
  },
  croatia: {
    country: 'Croatia', attribution: '© DGU Croatia', offline: false, phoneOnly: true,
    sheets: [CROATIAN(200, 11, 12), CROATIAN(100, 13, 14), CROATIAN(25, 15, 17)],
  },
  norway: {
    country: 'Norway', attribution: '© Kartverket (CC BY 4.0)', offline: true,
    sheets: all('https://cache.kartverket.no/v1/wmts/1.0.0/toporaster/default/webmercator/{z}/{y}/{x}.png', 8, 18),
  },
  estonia: {
    country: 'Estonia', attribution: '© Maa- ja Ruumiamet', offline: false,
    sheets: all('https://tiles.maaamet.ee/tm/tms/1.0.0/kaart@GMC/{z}/{x}/{-y}.png', 9, 18),
  },
  usa: {
    country: 'USA', attribution: 'USGS The National Map', offline: true,
    sheets: all(esri('basemap.nationalmap.gov/arcgis/rest/services/USGSTopo'), 9, 16),
  },
  canada: {
    country: 'Canada', attribution: '© NRCan (Open Government Licence)', offline: true,
    sheets: all(wms('https://maps.geogratis.gc.ca/wms/toporama_en', 'WMS-Toporama'), 11, 17),
  },
  japan: {
    // Free without asking, as long as the images come from there and this link is shown. Nothing about keeping them.
    country: 'Japan', attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html">© GSI Japan (国土地理院)</a>', offline: false,
    sheets: all('https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png', 9, 18),
  },
  taiwan: {
    country: 'Taiwan', attribution: '© NLSC Taiwan (國土測繪中心)', offline: false,
    sheets: all('https://wmts.nlsc.gov.tw/wmts/EMAP5_OPENDATA/default/GoogleMapsCompatible/{z}/{y}/{x}', 9, 16),
  },
  queensland: {
    country: 'Queensland', attribution: '© State of Queensland (CC BY 4.0)', offline: true,
    sheets: all(esri('spatial-gis.information.qld.gov.au/arcgis/rest/services/Basemaps/QldMap_Topo'), 9, 18),
  },
  newSouthWales: {
    country: 'New South Wales', attribution: '© State of New South Wales, Spatial Services (CC BY)', offline: true,
    // Further out it is the same drawing, only too small to read.
    sheets: all(esri('maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Topo_Map'), 14, 16),
  },
  tasmania: {
    country: 'Tasmania', attribution: '© State of Tasmania, the LIST (CC BY 3.0 AU)', offline: true,
    sheets: all(esri('services.thelist.tas.gov.au/arcgis/rest/services/Basemaps/Topographic'), 9, 18),
  },
} satisfies Record<string, Official>;
export type OfficialArea = keyof typeof OFFICIAL;
const MAPS: Record<OfficialArea, Official> = OFFICIAL;
const KEYS = (Object.keys(OFFICIAL) as OfficialArea[]).filter((key) => !(IN_BROWSER && MAPS[key].phoneOnly));
/** Where there is an official map, for the settings. */
export const COUNTRIES = KEYS.map((key) => MAPS[key].country);

const rings: Record<OfficialArea, number[][][]> = areas;
const isIn = (key: OfficialArea, at: LngLat) => rings[key].some((ring) => isInside(ring, at));

/** Whose map to show here, or nothing where no country offers one. */
export const officialAt = (at: LngLat): OfficialArea | '' => KEYS.find((key) => isIn(key, at)) ?? '';

/** The map to save on the phone for these places, or null: they have to lie in one area whose map may be kept. */
export function officialToSave(points: { lat: number; lng: number }[]): OfficialArea | null {
  if (points.length === 0) return null;
  return KEYS.find((key) => MAPS[key].offline && points.every((p) => isIn(key, [p.lng, p.lat]))) ?? null;
}

/** The whole world by the German survey. Its details end early outside of Europe, and it has no contour lines, so it is only for the overview. */
const OVERVIEW = {
  tiles: 'https://sgx.geodatenzentrum.de/wmts_topplus_open/tile/1.0.0/web/default/WEBMERCATOR/{z}/{y}/{x}.png',
  attribution: '<a href="https://sgx.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_topplusopen.html">© BKG (dl-de/by-2-0)</a>',
};
/** Where no country offers a map, the one of OpenTopoMap is close to it. */
export const OPEN_TOPO = {
  tiles: ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
  maxzoom: 17,
  attribution: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)',
};
const OTHERS_FROM = 9;

/** The box around an area, with what the maps show beyond the border. */
function around(key: OfficialArea): Box {
  const [lng, lat] = [0, 1].map((i) => rings[key].flatMap((ring) => ring.map((p) => p[i])));
  const [w, s, e, n] = grow([Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)], 5);
  return [Math.max(w, -180), s, Math.min(e, 180), n];
}

/** An image of 256 px is shown from half a zoom before its own, and the map counts in images of 512 px. */
const shownFrom = (tileZoom: number) => tileZoom - 1.5;

/** At any zoom, only one of the scales is visible, so only that one is loaded. `area`: see `officialAt`. */
export function officialMap(area: string, light: number): StyleSpecification {
  const key = KEYS.find((k) => k === area);
  const image = { type: 'raster', tileSize: 256 } as const;
  const sources: StyleSpecification['sources'] = {};
  const layers: RasterLayerSpecification[] = [];
  const sheets: Sheet[] = key ? MAPS[key].sheets : [];
  const first = key ? sheets[0].from : OTHERS_FROM;
  sources.overview = { ...image, tiles: [OVERVIEW.tiles], attribution: OVERVIEW.attribution, maxzoom: first - 1 };
  layers.push(raster('overview', light, { maxzoom: shownFrom(first) }));
  if (!key) {
    sources.others = { ...image, ...OPEN_TOPO, minzoom: first };
    layers.push(raster('others', light, { minzoom: shownFrom(first) }));
  }
  sheets.forEach(({ tiles, from, to }, i) => {
    const id = `sheet${i}`;
    const next = sheets[i + 1]?.from;
    // Some count the rows from the south.
    const scheme = tiles.includes('{-y}') ? 'tms' : 'xyz';
    sources[id] = { ...image, tiles: [tiles.replace('{-y}', '{y}')], scheme, minzoom: from, maxzoom: to, bounds: around(key!), attribution: MAPS[key!].attribution };
    layers.push(raster(id, light, { minzoom: shownFrom(from), ...(next && { maxzoom: shownFrom(next) }) }));
  });
  return { version: 8, ...NO_FADING, sources, layers: [background(light), ...layers, namesFromHere] };
}
