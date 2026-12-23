import { offsetFrom, prepareLine } from './nav';
import { boxAround } from './tiles';
import type { Pt } from './types';

/** Closed trails and diversions in Switzerland, from the Federal Roads Office through geo.admin.ch. */
export interface Closure {
  type: string;
  title: string;
  reason: string;
  duration: string;
  text: string;
}

const LAYER = 'ch.astra.wanderland-sperrungen_umleitungen';
const NEAR = 60; // m

/** Asks for a whole area, so the exact route is not sent. */
export function closuresUrl(points: Pt[]): string {
  const box = boxAround(points, 500).map((v) => v.toFixed(3)).join(',');
  const query = {
    geometryType: 'esriGeometryEnvelope', geometry: box, mapExtent: box, imageDisplay: '1000,1000,96', tolerance: '0',
    layers: `all:${LAYER}`, sr: '4326', lang: 'en', geometryFormat: 'geojson', returnGeometry: 'true', limit: '50',
  };
  const text = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `https://api3.geo.admin.ch/rest/services/api/MapServer/identify?${text}`;
}

const plain = (v: unknown) => (typeof v === 'string' ? v.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : '');

/** Keeps only what touches the route. */
export function parseClosures(body: any, points: Pt[]): Closure[] {
  if (!Array.isArray(body?.results)) throw new Error('The answer about closures could not be read.');
  const route = prepareLine(points);
  const found = new Map<string, Closure>();
  for (const { geometry, properties: p } of body.results) {
    const c = geometry?.coordinates;
    const parts: [number, number][][] = geometry?.type === 'MultiLineString' ? c : geometry?.type === 'LineString' ? [c] : [[c]];
    const touches = parts.some((part) => {
      const spots = part.map(([lng, lat]) => ({ lng, lat, ele: null }));
      if (spots.some((s) => offsetFrom(route, s) <= NEAR)) return true;
      const line = prepareLine(spots);
      return line.points.length > 1 && points.some((s) => offsetFrom(line, s) <= NEAR);
    });
    if (!touches) continue;
    const closure = {
      type: plain(p.sperrungen_type_en) || 'Closure', title: plain(p.title_en), reason: plain(p.reason_en),
      duration: plain(p.duration_en), text: plain(p.abstract_en),
    };
    found.set(JSON.stringify(closure), closure);
  }
  return [...found.values()];
}
