import { distance } from './geo';
import { formatDistance } from './format';
import type { Spot } from './osmSearch';
import { SPORTS, toSport } from './sports';
import { kindOf, type StopKind } from './stops';
import type { Hike, Place, PlaceList, Route } from './types';

/** Something the search found. `own` is what the person has saved. */
export interface Hit extends Spot {
  name: string;
  detail: string;
  own?: { type: 'place' | 'route' | 'hike'; id: string };
  /** How far down it belongs, from 0 for a summit to 1 for a shop. */
  weight: number;
}

/** What hikers look for comes first. The names are those of OpenStreetMap, without underscores. */
const KINDS: Record<string, [label: string, weight: number]> = {
  peak: ['Summit', 0], volcano: ['Summit', 0], alpinehut: ['Hut', 0], wildernesshut: ['Hut', 0], mountainpass: ['Pass', 0], saddle: ['Pass', 0],
  glacier: ['Glacier', 0], waterfall: ['Waterfall', 0], water: ['Lake', 0], lake: ['Lake', 0], valley: ['Valley', 0.1], ridge: ['Ridge', 0.2],
  city: ['Town', 0], town: ['Town', 0], place: ['Town', 0], placecapital: ['Town', 0], village: ['Village', 0], hamlet: ['Hamlet', 0.2],
  viewpoint: ['Viewpoint', 0.2], shelter: ['Shelter', 0.3], caveentrance: ['Cave', 0.3], cave: ['Cave', 0.3], station: ['Station', 0.2],
  campsite: ['Campsite', 0.4], camping: ['Campsite', 0.4], caravan: ['Campsite', 0.4], guidepost: ['Signpost', 0.6], information: ['Signpost', 0.6],
  hotel: ['Hotel', 0.6], hostel: ['Hotel', 0.6], guesthouse: ['Hotel', 0.6], chalet: ['Hotel', 0.7], restaurant: ['Restaurant', 0.8],
  cafe: ['Restaurant', 0.8], none: ['', 0.4], locality: ['', 0.5], isolateddwelling: ['', 0.5], farm: ['', 0.5], administrative: ['', 0.3],
};
const STOPS: Record<StopKind, string> = { train: 'Station', gondola: 'Cable car', boat: 'Boat landing', tram: 'Stop', bus: 'Stop' };
const kind = (name: unknown) => KINDS[String(name ?? '').replace(/_\d+$/, '').replace(/_/g, '')] ?? ['', 1];

/** "Summit, Grindelwald CH" */
const describe = (label: string, name: string, area = '', country = '') =>
  [label, [area === name ? '' : area, country.toUpperCase()].filter(Boolean).join(' ')].filter(Boolean).join(', ');

const hit = (name: unknown, lat: unknown, lng: unknown, detail: string, weight: number): Hit[] => {
  const spot = { lat: Number(lat), lng: Number(lng) };
  return typeof name === 'string' && name.trim() && Number.isFinite(spot.lat) && Number.isFinite(spot.lng)
    ? [{ name: name.trim(), ...spot, detail, weight }]
    : [];
};

/** Transitous may be asked while someone types, unlike OpenStreetMap. The middle of the map is only sent to about a kilometre. */
export const suggestUrl = (text: string, near: Spot) =>
  `https://api.transitous.org/api/v1/geocode?text=${encodeURIComponent(text)}&numResults=20&placeBias=2&place=${near.lat.toFixed(2)},${near.lng.toFixed(2)}`;

export function readSuggestions(answer: unknown): Hit[] {
  if (!Array.isArray(answer)) return [];
  return answer.flatMap((r) => {
    const area = r?.areas?.find?.((a: any) => a?.default)?.name;
    if (r?.type === 'STOP') {
      const stop = kindOf(r.modes ?? []);
      return hit(r.name, r.lat, r.lon, describe(stop ? STOPS[stop] : 'Stop', r.name, area, r.country), stop === 'bus' || stop === 'tram' ? 0.5 : 0.2);
    }
    const name = r?.type === 'ADDRESS' && r.houseNumber ? `${r.name} ${r.houseNumber}` : r?.name;
    const [label, weight] = kind(r?.category);
    return hit(name, r?.lat, r?.lon, describe(r?.type === 'ADDRESS' ? 'Address' : label, name, area, r?.country), weight);
  });
}

/** OpenStreetMap knows more places, but may only be asked when the person has finished typing. Places in view come first. */
export function fullUrl(text: string, near: Spot): string {
  const box = [near.lng - 0.6, near.lat + 0.4, near.lng + 0.6, near.lat - 0.4].map((v) => v.toFixed(2)).join(',');
  return `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=15&viewbox=${box}&q=${encodeURIComponent(text)}`;
}

export function readFull(answer: unknown): Hit[] {
  if (!Array.isArray(answer)) return [];
  return answer.flatMap((r) => {
    const a = r?.address ?? {};
    const area = a.village ?? a.town ?? a.city ?? a.municipality ?? a.county ?? a.state;
    const [label, weight] = kind(r?.type === 'yes' ? r?.category : r?.type);
    const name = r?.name || String(r?.display_name ?? '').split(',')[0];
    return hit(name, r?.lat, r?.lon, describe(label, name, area, a.country_code), weight);
  });
}

/** The same letters for "Zürich", "Zurich" and "Zuerich". */
const plain = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/([aou])e/g, '$1');
const words = (text: string) => plain(text).split(/[\s,.;:()/\-–'’"&|+]+/).filter(Boolean);

/** How well a name fits what was typed: 0 is the same, 4 is hardly at all. */
export function fit(text: string, name: string, more = ''): number {
  const typed = words(text);
  const own = words(name);
  const starts = (list: string[]) => typed.every((t) => list.some((w) => w.startsWith(t)));
  if (own.join(' ') === typed.join(' ')) return 0;
  if (own.join(' ').startsWith(typed.join(' '))) return 1;
  if (starts(own)) return 2;
  return starts([...own, ...words(more)]) || plain(name).includes(plain(text).trim()) ? 3 : 4;
}

const NEAR = 1500; // m
const MOST = 8;

/** The best first: how well the name fits, what it is, and how far it is from the middle of the map. */
export function rank(hits: Hit[], text: string, near: Spot): Hit[] {
  const scored = hits
    .map((h) => {
      const fits = fit(text, h.name, h.detail);
      return { h, fits, score: fits + h.weight + 0.8 * Math.log10(1 + distance(h, near) / 5000) };
    })
    .sort((a, b) => a.score - b.score);
  const good = scored.filter((s) => s.fits < 4);
  const list: Hit[] = [];
  // Without a match, a few that are written nearly the same, for typing errors.
  for (const { h } of good.length > 0 ? good : scored.slice(0, 4)) {
    const twin = list.some((o) => plain(o.name) === plain(h.name) && distance(o, h) < NEAR && (o.detail === h.detail || h.weight >= 0.4));
    if (!twin) list.push(h);
  }
  return list.slice(0, MOST);
}

/** True if the first hit is surely the one that was meant: no other place has exactly this name. */
export const isSure = (hits: Hit[], text: string) =>
  hits.length === 1 || (hits.length > 0 && fit(text, hits[0].name) === 0 && hits.slice(1).every((h) => fit(text, h.name) > 0 || (!h.own && distance(h, hits[0]) < NEAR)));

/** Works without a connection. */
export function findOwn(text: string, saved: { places: Place[]; lists: PlaceList[]; routes: Pick<Route, 'id' | 'name' | 'distance'>[]; hikes: Hike[] }): Hit[] {
  const { places, lists, routes, hikes } = saved;
  const all: Hit[] = [
    ...places.map((p): Hit => {
      const list = lists.find((l) => l.id === p.listId);
      // The note only counts, and shows, if the name does not fit.
      const detail = [list ? `${list.emoji} ${list.name}` : 'Saved place', fit(text, p.name) < 4 ? '' : p.note].filter(Boolean).join(', ');
      return { name: p.name, lat: p.lat, lng: p.lng, detail, weight: 0, own: { type: 'place', id: p.id } };
    }),
    ...routes.map((r): Hit => ({ name: r.name, lat: 0, lng: 0, detail: `Planned route, ${formatDistance(r.distance)}`, weight: 0, own: { type: 'route', id: r.id } })),
    ...hikes.filter((h) => h.status === 'finished').map((h): Hit => ({ name: h.name, lat: 0, lng: 0, detail: `Recorded ${SPORTS[toSport(h.sport)].name.toLowerCase()}`, weight: 0, own: { type: 'hike', id: h.id } })),
  ];
  return all
    .map((h) => ({ h, fits: fit(text, h.name, h.own?.type === 'place' ? h.detail : '') }))
    .filter((s) => s.fits < 4)
    .sort((a, b) => a.fits - b.fits)
    .slice(0, 4)
    .map((s) => s.h);
}

/** "46.6749, 7.9993", as copied from another map. */
export function readCoordinates(text: string): Hit | null {
  const m = text.trim().match(/^(-?\d{1,2}\.\d+)°?\s*[,;\s]\s*(-?\d{1,3}\.\d+)°?$/);
  if (!m || Math.abs(Number(m[1])) > 90 || Math.abs(Number(m[2])) > 180) return null;
  return { name: text.trim(), lat: Number(m[1]), lng: Number(m[2]), detail: 'Coordinates', weight: 0 };
}
