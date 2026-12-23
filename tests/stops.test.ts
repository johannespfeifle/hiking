import { expect, test } from 'vitest';
import {
  ALL_SQUARES, byImportance, decodeLine, departuresUrl, MAIN_SQUARES, parseDepartures, parseMapStops, parseTrack, stopsUrl, tripFor,
  withoutCopies, type MapStop, type StopLine, type Track,
} from '../src/lib/stops';
import { squaresIn } from '../src/lib/tiles';

const stop = (id: string, kind: MapStop['kind'], lng: number, importance = 0): MapStop => ({ id, name: id, lat: 46.6, lng, kind, importance });
const station = { ...stop('a:1', 'train', 7.908), name: 'Lauterbrunnen' };

test('a square asks for the area around the spot, and only close ones for trams and buses', () => {
  const [square] = squaresIn([7.9, 46.6, 7.901, 46.601], MAIN_SQUARES, 15)!;
  const url = new URL(stopsUrl(square, MAIN_SQUARES));
  // The service wants the south east corner first, then the north west one.
  const [south, east] = url.searchParams.get('min')!.split(',').map(Number);
  const [north, west] = url.searchParams.get('max')!.split(',').map(Number);
  expect(south < 46.6 && north > 46.6 && west < 7.9 && east > 7.9).toBe(true);
  expect(url.searchParams.get('modes')).toContain('AERIAL_LIFT');
  expect(url.searchParams.get('modes')).not.toContain('BUS');
  expect(new URL(stopsUrl('4275/2894', ALL_SQUARES)).searchParams.has('modes')).toBe(false);
});

test('a stop gets the symbol of its most important kind', () => {
  const at = (stopId: string, modes: string[]) => ({ name: stopId, stopId, lat: 46.6, lon: 7.9, importance: 0.1, modes });
  const found = parseMapStops([
    at('station', ['BUS', 'REGIONAL_RAIL']), at('lift', ['BUS', 'AERIAL_LIFT']), at('rack railway', ['FUNICULAR']), at('taxi', ['ODM']),
    at('bus', ['COACH', 'BUS']), { ...at('nowhere', ['BUS']), lat: undefined },
  ]);
  expect(found.map((s) => [s.id, s.kind])).toEqual([['station', 'train'], ['lift', 'gondola'], ['rack railway', 'train'], ['bus', 'bus']]);
  expect(() => parseMapStops({ error: 'x' })).toThrow('could not be read');
});

test('important stops come first, and copies of a station are left out', () => {
  const all = [stop('bus', 'bus', 7.9, 0.9), stop('copy', 'train', 7.901, 0.1), stop('main', 'train', 7.9, 0.5), stop('next', 'train', 7.91, 0.2), stop('lift', 'gondola', 7.9)];
  expect(withoutCopies(byImportance(all)).map((s) => s.id)).toEqual(['main', 'next', 'lift', 'bus']);
});

const leaving = (time: string, more = {}) => ({
  place: { name: 'Lauterbrunnen', departure: `2026-12-24T${time}:00Z`, scheduledDeparture: `2026-12-24T${time}:00Z`, track: '3' },
  mode: 'FUNICULAR', routeShortName: '63', displayName: '63', headsign: 'Wengen', tripId: time, realTime: false, cancelled: false,
  pickupDropoffType: 'NORMAL', ...more,
});

test('departures are put together by line and direction', () => {
  const lines = parseDepartures({ stopTimes: [
    leaving('07:30'), leaving('07:00'), leaving('07:00', { tripId: 'the same from another timetable' }),
    leaving('06:30', { headsign: 'Kleine Scheidegg' }),
    leaving('08:00', { mode: 'AERIAL_LIFT', place: { ...leaving('08:00').place, name: 'Lauterbrunnen (Seilbahn)', track: undefined } }),
    leaving('08:10', { mode: 'ODM' }), leaving('08:15', { pickupDropoffType: 'NOT_ALLOWED' }),
  ] }, station);
  expect(lines.map((l) => [l.kind, l.towards, l.from, l.departures.length])).toEqual([
    ['train', 'Kleine Scheidegg', null, 1], ['train', 'Wengen', null, 2], ['gondola', 'Wengen', 'Lauterbrunnen (Seilbahn)', 1],
  ]);
  expect(lines[1].departures[0]).toEqual({ time: Date.UTC(2026, 11, 24, 7), delay: null, cancelled: false, platform: '3', trip: '07:00' });
  expect(parseDepartures({ stopTimes: [] }, station)).toEqual([]);
  expect(() => parseDepartures({}, station)).toThrow('could not be read');
  expect(new URL(departuresUrl(station)).searchParams.get('stopId')).toBe('a:1');
});

test('delays, cancelled trips, and trains that only have a number', () => {
  const lines = parseDepartures({ stopTimes: [
    leaving('07:04', { realTime: true, place: { name: 'Lauterbrunnen', departure: '2026-12-24T07:04:00Z', scheduledDeparture: '2026-12-24T07:00:00Z' } }),
    leaving('07:30', { cancelled: true, pickupDropoffType: 'NOT_ALLOWED' }),
    leaving('07:40', { mode: 'REGIONAL_RAIL', routeShortName: '', displayName: 'TER 18902', headsign: '', tripTo: { name: 'Vallorcine' } }),
    leaving('08:40', { mode: 'REGIONAL_RAIL', routeShortName: '', displayName: 'TER 18904', headsign: '', tripTo: { name: 'Vallorcine' } }),
  ] }, station);
  expect(lines[0].departures.map((d) => [d.delay, d.cancelled])).toEqual([[4, false], [null, true]]);
  expect(lines[1]).toMatchObject({ name: 'TER', towards: 'Vallorcine' });
  expect(lines[1].departures).toHaveLength(2);
});

test('the way of a trip is read, without walks', () => {
  // The example of the format's inventor.
  const points = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
  expect(decodeLine(points, 5)).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
  const leg = { mode: 'BUS', legGeometry: { points, precision: 5 }, from: { name: 'A' }, to: { name: 'B' } };
  const [track, ...rest] = parseTrack({ legs: [{ ...leg, mode: 'WALK' }, leg] });
  expect(rest).toEqual([]);
  expect(track).toMatchObject({ kind: 'bus', ends: ['A', 'B'] });
  expect(track.points[0]).toEqual({ lat: 38.5, lng: -120.2 });
  expect(() => parseTrack({ error: 'x' })).toThrow('could not be read');
});

test('one trip is enough for both directions of a line', () => {
  const line = (name: string, towards: string): StopLine => ({ key: `${name}/${towards}`, kind: 'train', name, towards, from: null, departures: [] });
  const lines = [line('S6', 'Uetikon'), line('S6', 'Baden'), line('63', 'Wengen'), line('63', 'Kleine Scheidegg')];
  const loaded: Track[][] = [];
  const asked: string[] = [];
  const ways: Record<string, string[]> = { Uetikon: ['Baden', 'Uetikon'], Wengen: ['Lauterbrunnen', 'Wengen'] };
  for (let next = tripFor(lines, loaded); next; next = tripFor(lines, loaded)) {
    asked.push(next.towards);
    // The last one fails or has no way.
    loaded[lines.indexOf(next)] = ways[next.towards] ? [{ kind: 'train', ends: ways[next.towards], points: [] }] : [];
  }
  expect(asked).toEqual(['Uetikon', 'Wengen', 'Kleine Scheidegg']);
});
