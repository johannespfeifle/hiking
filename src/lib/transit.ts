/** Swiss timetable from transport.opendata.ch. Free, without an account. */
const API = 'https://transport.opendata.ch/v1';

export interface Stop {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** Metres from the searched spot, if one was given. */
  distance: number | null;
}

export interface Leg {
  /** For example "B 421", or null for a walk. */
  line: string | null;
  from: string;
  to: string;
  towards: string | null;
  departure: number;
  arrival: number;
  platform: string | null;
  /** Minutes. */
  delay: number;
}

export interface Connection {
  departure: number;
  arrival: number;
  transfers: number;
  legs: Leg[];
}

export const inSwitzerland = (p: { lat: number; lng: number }) =>
  p.lat > 45.8 && p.lat < 47.82 && p.lng > 5.94 && p.lng < 10.5;

export const stopsNearUrl = (p: { lat: number; lng: number }) =>
  // The service calls the latitude x. Three decimals are enough to find a stop.
  `${API}/locations?x=${p.lat.toFixed(3)}&y=${p.lng.toFixed(3)}&type=station`;

export const stopsByNameUrl = (name: string) => `${API}/locations?query=${encodeURIComponent(name)}&type=station`;

const two = (n: number) => String(n).padStart(2, '0');

export function connectionsUrl(from: string, to: string, at: Date, arriveBy: boolean): string {
  const date = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  return `${API}/connections?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&date=${date}&time=${encodeURIComponent(time)}&isArrivalTime=${arriveBy ? 1 : 0}&limit=6`;
}

export function parseStops(body: any): Stop[] {
  return (body?.stations ?? [])
    // Entries without an id are addresses or places, not stops.
    .filter((s: any) => s?.id && s.name && typeof s.coordinate?.x === 'number' && typeof s.coordinate?.y === 'number')
    .map((s: any) => ({
      id: String(s.id), name: s.name, lat: s.coordinate.x, lng: s.coordinate.y,
      distance: typeof s.distance === 'number' ? s.distance : null,
    }));
}

const time = (point: any, key: 'departure' | 'arrival') => (point?.[`${key}Timestamp`] ?? NaN) * 1000;

/**
 * Best first: the last one that is still in time, or the next one to leave. To fill its list, the
 * timetable also returns connections of other days. Those would be mistaken for the chosen day.
 */
export function bestConnections(found: Connection[], at: number, arriveBy: boolean): Connection[] {
  const NEAR = 10 * 3600000;
  return found
    .filter((c) => (arriveBy ? c.arrival <= at + 60000 && c.arrival > at - NEAR : c.departure >= at - 60000 && c.departure < at + NEAR))
    .sort((a, b) => (arriveBy ? b.arrival - a.arrival || b.departure - a.departure : a.departure - b.departure));
}

export function parseConnections(body: any): Connection[] {
  return (body?.connections ?? [])
    .map((c: any) => ({
      departure: time(c.from, 'departure'),
      arrival: time(c.to, 'arrival'),
      transfers: c.transfers ?? 0,
      legs: (c.sections ?? []).map((s: any): Leg => ({
        line: s.journey ? [s.journey.category, s.journey.number].filter(Boolean).join(' ') : null,
        from: s.departure?.station?.name ?? '',
        to: s.arrival?.station?.name ?? '',
        towards: s.journey?.to ?? null,
        departure: time(s.departure, 'departure'),
        arrival: time(s.arrival, 'arrival'),
        platform: s.departure?.platform || null,
        delay: s.departure?.delay ?? 0,
      })),
    }))
    .filter((c: Connection) => Number.isFinite(c.departure) && Number.isFinite(c.arrival));
}
