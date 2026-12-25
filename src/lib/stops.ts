import { distance } from './geo';
import { squareBox } from './tiles';
import type { LngLat } from './types';

/** Stops and departures from Transitous, which brings together the open timetables of many countries. Free, without an account. */
const API = 'https://api.transitous.org/api';
export const SOURCES_URL = 'https://transitous.org/sources/';

/** The most important first. */
const KINDS = {
  // Swiss timetables count rack railways as funiculars, for example the one to Kleine Scheidegg.
  train: ['HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_FAST_RAIL', 'REGIONAL_RAIL', 'SUBURBAN', 'SUBWAY', 'FUNICULAR'],
  gondola: ['AERIAL_LIFT'],
  boat: ['FERRY'],
  tram: ['TRAM'],
  bus: ['BUS', 'COACH'],
};
export type StopKind = keyof typeof KINDS;
const ORDER = Object.keys(KINDS) as StopKind[];
export const kindOf = (modes: string[]) => ORDER.find((kind) => modes.some((mode) => KINDS[kind].includes(mode)));

/** Only on the map and on the signs of lines, the same as in the symbols in assets/stops. */
export const stopColors: Record<StopKind, string> = {
  train: '#d92d3a', gondola: '#0d8577', boat: '#3451c7', tram: '#8a5a2b', bus: '#b87500',
};

export interface MapStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
  kind: StopKind;
  /** From 0 to 1. The more connections, the higher. */
  importance: number;
}

/** The zoom of the squares that are loaded: large ones without trams and buses, small ones with everything. */
export const MAIN_SQUARES = 10;
export const ALL_SQUARES = 13;

export function stopsUrl(square: string, zoom: number): string {
  const [w, s, e, n] = squareBox(square, zoom).map((v) => v.toFixed(5));
  const modes = zoom < ALL_SQUARES ? `&modes=${[...KINDS.train, ...KINDS.gondola, ...KINDS.boat].join(',')}` : '';
  return `${API}/v1/map/stops?min=${s},${e}&max=${n},${w}&grouped=true${modes}`;
}

const unreadable = () => new Error('The answer of the timetable could not be read.');

export function parseMapStops(body: any): MapStop[] {
  if (!Array.isArray(body)) throw unreadable();
  return body.flatMap((s) => {
    const kind = kindOf(s?.modes ?? []);
    if (!kind || !s.stopId || !s.name || typeof s.lat !== 'number' || typeof s.lon !== 'number') return [];
    return [{ id: s.stopId, name: s.name, lat: s.lat, lng: s.lon, kind, importance: s.importance ?? 0 }];
  });
}

const isLocal = (s: MapStop) => s.kind === 'tram' || s.kind === 'bus';

/** Trams and buses last. */
export const byImportance = (stops: MapStop[]) =>
  [...stops].sort((a, b) => Number(isLocal(a)) - Number(isLocal(b)) || b.importance - a.importance || (a.id < b.id ? -1 : 1));

const SAME = 200; // metres

/** Foreign timetables have their own entry for some stations, often without any departures. Keeps the first of them. */
export function withoutCopies(stops: MapStop[]): MapStop[] {
  const trains: MapStop[] = [];
  return stops.filter((s) => {
    if (s.kind !== 'train') return true;
    if (trains.some((t) => Math.abs(t.lat - s.lat) < 0.002 && distance(t, s) < SAME)) return false;
    trains.push(s);
    return true;
  });
}

export interface Departure {
  time: number;
  /** Minutes. Null if there is no live information. */
  delay: number | null;
  cancelled: boolean;
  platform: string | null;
  trip: string;
}

/** A line at a stop, in one direction. */
export interface StopLine {
  key: string;
  kind: StopKind;
  /** For example "R62". Empty if the timetable has no name for it. */
  name: string;
  towards: string;
  /** The stop next to this one where it leaves, if it has another name. */
  from: string | null;
  departures: Departure[];
}

/** The radius also catches the cable car or the bus in front of the station. */
export const departuresUrl = (stop: MapStop) =>
  `${API}/v5/stoptimes?stopId=${encodeURIComponent(stop.id)}&n=60&radius=100&withAlerts=false`;

/** The next to leave first. */
export function parseDepartures(body: any, stop: MapStop): StopLine[] {
  if (!Array.isArray(body?.stopTimes)) throw unreadable();
  const lines = new Map<string, StopLine>();
  for (const t of body.stopTimes) {
    const kind = kindOf([t.mode]);
    const planned = Date.parse(t.place?.scheduledDeparture ?? '');
    const time = Date.parse(t.place?.departure ?? '') || planned;
    const cancelled = !!(t.cancelled || t.tripCancelled);
    // At some stops nobody may get on.
    if (!kind || !time || (t.pickupDropoffType === 'NOT_ALLOWED' && !cancelled)) continue;
    // Some countries only have the number of the train, which is different every time.
    const name = t.routeShortName || (t.displayName ?? '').replace(/\s*\d{3,}$/, '');
    const towards = t.headsign || t.tripTo?.name || '';
    const from = t.place.name === stop.name ? null : (t.place.name ?? null);
    const key = [kind, name, towards, from].join('/');
    const line: StopLine = lines.get(key) ?? { key, kind, name, towards, from, departures: [] };
    lines.set(key, line);
    // Two timetables can hold the same train.
    if (line.departures.some((d) => d.time === time)) continue;
    line.departures.push({
      time, cancelled, delay: t.realTime ? Math.round((time - (planned || time)) / 60000) : null,
      platform: t.place.track || null, trip: t.tripId,
    });
  }
  for (const line of lines.values()) line.departures.sort((a, b) => a.time - b.time);
  return [...lines.values()].sort((a, b) => a.departures[0].time - b.departures[0].time);
}

/** The way of a line on the map. */
export interface Track {
  kind: StopKind;
  /** Its first and last stop. */
  ends: string[];
  points: { lat: number; lng: number }[];
}

export const tripUrl = (trip: string) => `${API}/v5/trip?tripId=${encodeURIComponent(trip)}`;

export function parseTrack(body: any): Track[] {
  if (!Array.isArray(body?.legs)) throw unreadable();
  return body.legs.flatMap((leg: any) => {
    const kind = kindOf([leg.mode]);
    if (!kind || !leg.legGeometry?.points) return [];
    const points = decodeLine(leg.legGeometry.points, leg.legGeometry.precision ?? 6).map(([lng, lat]) => ({ lng, lat }));
    return [{ kind, ends: [leg.from?.name, leg.to?.name].filter(Boolean), points }];
  });
}

/** Reads the short text form of a line, which holds the steps from point to point. */
export function decodeLine(text: string, precision: number): LngLat[] {
  const points: LngLat[] = [];
  const at = [0, 0];
  let i = 0;
  while (i < text.length) {
    for (const axis of [0, 1]) {
      let value = 0;
      let factor = 1;
      let byte: number;
      do {
        byte = text.charCodeAt(i++) - 63;
        value += (byte & 31) * factor;
        factor *= 32;
      } while (byte >= 32);
      at[axis] += value % 2 ? -(value + 1) / 2 : value / 2;
    }
    points.push([at[1] / 10 ** precision, at[0] / 10 ** precision]);
  }
  return points;
}

/**
 * The trips whose ways show where all lines of a stop go. A trip in one direction also shows the
 * way back, so most lines need only one.
 */
export function tripFor(lines: StopLine[], loaded: Track[][]): StopLine | undefined {
  return lines.find((line, i) => !loaded[i] && !loaded.some((tracks, k) =>
    tracks && lines[k].kind === line.kind && lines[k].name === line.name && tracks.some((t) => t.ends.includes(line.towards))));
}
