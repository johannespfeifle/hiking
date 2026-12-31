import { distance } from './geo';
import { isInside } from './areas';
import { worldX, worldY } from './tiles';
import type { Spot } from './osmSearch';

const WORLD = 40_075_017; // m, around the equator

/** A day the way names begin with it, like 20261224. */
export function dayOf(t: number): string {
  const d = new Date(t);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((v) => String(v).padStart(2, '0')).join('');
}

/** The name of every new route and hike: 20261224_Grindelwald-Faulhorn. A round trip has no end: 20261224_Grindelwald. */
export function tripName(t: number, start: string | null, end: string | null): string {
  return `${dayOf(t)}_${[...new Set([start, end].filter((name) => !!name))].join('-')}`;
}

/** The name as long as the places are not known, for example offline. */
export const unnamed = (t: number, what: 'Route' | 'Hike' | 'Run' | 'Ride') => tripName(t, what, null);
export const isUnnamed = (name: string) => /^\d{8}_(Route|Hike|Run|Ride)$/.test(name);

const SAME = 100; // m

/**
 * A name as the title of a window: `20261224_First-Faulhorn` is "First – Faulhorn", with its day in a line of its own.
 * A hyphen may also belong to a place, as in Garmisch-Partenkirchen. It only stands between two places if it is the
 * only one and the hike ends elsewhere.
 */
export function nameTitle(name: string, points: Spot[]): { title: string; day: number | null } {
  const [, year, month, date, places] = /^(\d{4})(\d\d)(\d\d)_(.+)$/.exec(name) ?? [];
  if (!places) return { title: name, day: null };
  const [first, last] = [points[0], points[points.length - 1]];
  const two = places.split('-').length === 2 && !!first && distance(first, last) > SAME;
  return { title: two ? places.replace('-', ' – ') : places, day: new Date(+year, +month - 1, +date).getTime() };
}

/** What a place may be called after: how many metres closer it must be than a village, and how far away it may be at most. */
const SUMMIT = [0];
const STATION = [40];
const HOUSE = [60, 150];
const AREA = [200];
const KINDS: Record<string, number[]> = {
  'Alpiner Gipfel': SUMMIT, Hauptgipfel: SUMMIT, Gipfel: SUMMIT, Haupthuegel: SUMMIT, Huegel: SUMMIT,
  Pass: SUMMIT, Strassenpass: SUMMIT, Aussichtspunkt: SUMMIT, See: [30, 150], Ort: [0],
  'Haltestelle Bahn': STATION, 'Haltestelle Schiff': STATION, 'Uebrige Bahnen': STATION, 'Haltestelle Bus': [150],
  Gebaeude: HOUSE, 'Offenes Gebaeude': HOUSE, Ortsteil: AREA, 'Flurname swisstopo': AREA, 'Lokalname swisstopo': AREA,
};

/** Asks swisstopo for the names within 300 m. It finds the small ones only if the area is given in metres. */
export function swissNamesUrl({ lat, lng }: Spot): string {
  const [x, y] = toMetres([lng, lat]);
  const margin = 300 / Math.cos((lat * Math.PI) / 180);
  const box = [x - margin, y - margin, x + margin, y + margin].map(Math.round).join(',');
  const query = {
    geometryType: 'esriGeometryEnvelope', geometry: box, mapExtent: box, imageDisplay: '1000,1000,96', tolerance: '0',
    layers: 'all:ch.swisstopo.swissnames3d', sr: '3857', lang: 'de', geometryFormat: 'geojson', returnGeometry: 'true', limit: '200',
  };
  const text = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `https://api3.geo.admin.ch/rest/services/api/MapServer/identify?${text}`;
}

/** The name that fits this place best, or null. */
export function readSwissName(body: any, spot: Spot): string | null {
  if (!Array.isArray(body?.results)) throw new Error('The answer about names could not be read.');
  const at = toMetres([spot.lng, spot.lat]);
  const scale = Math.cos((spot.lat * Math.PI) / 180);
  let best: { name: string; far: number } | null = null;
  for (const { geometry, properties: p } of body.results) {
    // Other languages have names for the same places, such as Lucerna for Luzern.
    if (!(p?.objektart in KINDS) || p.status !== 'offiziell' || !geometry) continue;
    // The corners of the area that is asked for are 425 m away.
    const [extra, reach = 450] = KINDS[p.objektart];
    const far = metresTo(geometry, at) * scale;
    if (far <= reach && (!best || far + extra < best.far)) best = { name: String(p.name).trim(), far: far + extra };
  }
  return best?.name || null;
}

const toMetres = ([lng, lat]: [number, number]): [number, number] => [(worldX(lng) - 0.5) * WORLD, (0.5 - worldY(lat)) * WORLD];

function metresTo(geometry: { type: string; coordinates: any }, at: [number, number]): number {
  if (geometry.type.endsWith('Polygon')) {
    const areas: number[][][][] = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    if (areas.some(([edge]) => isInside(edge, at))) return 0;
  }
  const numbers: number[] = geometry.coordinates.flat(Infinity);
  // Heights would make it three numbers for each point.
  const size = pointSize(geometry.coordinates);
  let far = Infinity;
  for (let i = 0; i < numbers.length; i += size) far = Math.min(far, Math.hypot(numbers[i] - at[0], numbers[i + 1] - at[1]));
  return far;
}

const pointSize = (c: any): number => (Array.isArray(c[0]) ? pointSize(c[0]) : c.length);
