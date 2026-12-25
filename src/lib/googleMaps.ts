import { strFromU8, unzipSync } from 'fflate';
import { distance } from './geo';
import { cellCentre } from './s2';
import type { Place } from './types';

type Spot = { lat: number; lng: number };

export interface GooglePlace {
  /** Name of the list in Google Maps, which is the name of its file. */
  list: string;
  name: string;
  note: string;
  /** Empty if the export has none. */
  url: string;
  /** From a list, not one of the starred or labelled places. */
  inList: boolean;
  /** Exact, or null if the export does not say. */
  at: Spot | null;
  /** Roughly where it is, see s2.ts. */
  near: Spot | null;
}

/** How far a place can be from its rough position. It was up to 2.6 km for twelve famous places. */
export const NEAR = 5_000;

const MAPS_LINK = /^https?:\/\/((www\.|maps\.)?google\.[a-z.]+(\/maps|\/?\?)|maps\.app\.goo\.gl\/|goo\.gl\/maps)/i;
const MAX_FILE = 50e6;

function spot(lat: number, lng: number): Spot | null {
  const valid = Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  return valid ? { lat, lng } : null;
}

/** What a link to Google Maps says about the location. */
export function readLink(url: string): { at: Spot | null; near: Spot | null } {
  let text = url;
  try {
    text = decodeURIComponent(url);
  } catch {
    // A stray % sign. The link is still readable without decoding.
  }
  const pair = String.raw`(-?\d{1,2}\.\d+),\s*\+?(-?\d{1,3}\.\d+)`;
  const exact =
    /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(text) ?? new RegExp(String.raw`(?:/search/|/place/|[?&](?:q|query)=)${pair}`).exec(text);
  const at = exact && spot(Number(exact[1]), Number(exact[2]));
  const code = /0x([0-9a-f]{1,16}):0x[0-9a-f]+/i.exec(text);
  return { at, near: at ?? (code && cellCentre(code[1])) };
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c !== '')) rows.push(row);
    row = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  endRow();
  return rows;
}

const coordinates = (at: Spot) => `${at.lat.toFixed(5)}, ${at.lng.toFixed(5)}`;

/** One list. Column names are translated, except for "URL". Lists of other things than places, like web pages, have other links. */
function fromCsv(list: string, text: string): GooglePlace[] {
  let link = -1;
  return parseCsv(text).flatMap((row) => {
    const title = row.findIndex((c) => /^url$/i.test(c.trim()));
    if (title >= 0) link = title;
    const at = row.findIndex((c) => MAPS_LINK.test(c.trim()));
    // A place without a link is still one that was saved.
    if (title >= 0 || (at < 0 && (link < 1 || !row[0].trim() || row[link]?.trim() !== ''))) return [];
    const url = at < 0 ? '' : row[at].trim();
    const found = readLink(url);
    const name = (at !== 0 && row[0].trim()) || (found.at ? coordinates(found.at) : '');
    const note = row.filter((_, i) => i !== at && (i > 0 || at === 0)).map((c) => c.trim()).filter(Boolean).join('\n');
    return [{ list, name, note, url, inList: true, ...found }];
  });
}

const string = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Starred and labelled places. */
function fromJson(list: string, text: string): GooglePlace[] {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) return [];
  return data.features.flatMap((f: any): GooglePlace[] => {
    const p = f?.properties ?? {};
    // Reviews look the same, but are not places that were saved.
    if ('five_star_rating_published' in p || 'review_text_published' in p) return [];
    const [lng, lat] = f?.geometry?.coordinates ?? [];
    const url = string(p.google_maps_url) || string(p['Google Maps URL']);
    const link = readLink(url);
    const at = (typeof lat === 'number' && typeof lng === 'number' ? spot(lat, lng) : null) ?? link.at;
    const place = p.location ?? p.Location ?? {};
    const name = string(place.name) || string(place['Business Name']) || string(p.name) || string(p.Title) || string(place.address);
    if (!at && !name) return [];
    return [{ list, name: name || coordinates(at!), note: string(p.Comment), url, inList: false, at, near: at ?? link.near }];
  });
}

/** The number Google gives to a place. It is the same in all links to it, however they look. */
export function placeNumber(url: string): string | null {
  const hex = /0x[0-9a-f]+:0x([0-9a-f]{1,16})/i.exec(url)?.[1];
  const id = hex ? BigInt(`0x${hex}`).toString() : /[?&]cid=(\d+)/.exec(url)?.[1];
  return id && id !== '0' ? id : null;
}

export interface Export {
  places: GooglePlace[];
  /** Lists in which nothing looks like a place, such as saved web pages, with the site their links go to. */
  unread: { list: string; rows: number; site: string }[];
}

/** Reads the ZIP of Google Takeout, or one file out of it. Goes by content, since file names are translated. */
export function readExport(fileName: string, bytes: Uint8Array): Export {
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const files = isZip
    ? unzipSync(bytes, { filter: (f) => /\.(csv|json)$/i.test(f.name) && f.originalSize < MAX_FILE })
    : { [fileName]: bytes };
  const unread: Export['unread'] = [];
  const places = Object.entries(files).flatMap(([path, content]) => {
    const text = strFromU8(content).replace(/^\uFEFF/, '');
    const list = path.split('/').pop()!.replace(/\.\w+$/, '');
    if (/^\s*[{[]/.test(text)) return fromJson(list, text);
    const found = fromCsv(list, text);
    if (found.length === 0) {
      const rows = parseCsv(text).slice(1);
      const site = rows.flat().map((c) => /^\s*https?:\/\/([^/?#\s]+)/i.exec(c)?.[1]).find(Boolean) ?? '';
      if (rows.length > 0) unread.push({ list, rows: rows.length, site });
    }
    return found;
  });
  // Only starred places come with their location. If one is in a list too, the list gets it from there.
  const exact = new Map<string, Spot>();
  for (const { url, at } of places) {
    const id = at && placeNumber(url);
    if (id) exact.set(id, at);
  }
  return { places: places.map((p) => (p.at ? p : { ...p, at: exact.get(placeNumber(p.url) ?? '') ?? null })), unread };
}

/** A saved place with the name of its list. */
export type SavedPlace = Pick<Place, 'id' | 'name' | 'lat' | 'lng' | 'link' | 'rough'> & { list: string };

function isSame(place: GooglePlace, name: string, number: string | null, s: SavedPlace, savedNumber: string | null) {
  if (number && savedNumber) return number === savedNumber;
  const spot = place.at ?? place.near;
  const sameName = s.name.trim().toLocaleLowerCase() === name;
  if (!spot) return sameName;
  const both = !!place.at && !s.rough;
  return distance(spot, s) < (sameName ? (both ? 500 : NEAR) : both ? 5 : 0);
}

export interface Sorted {
  /** Not saved yet, with an exact or a rough location. */
  add: GooglePlace[];
  /** Saved places that were only roughly known, and now have their location. */
  fix: { id: string; at: Spot }[];
  /** Nothing says where these are. */
  lost: GooglePlace[];
}

/** Compares an export with what is saved. A place in several lists goes into all of them, as in Google Maps. */
export function sortOut(places: GooglePlace[], saved: SavedPlace[]): Sorted {
  const plain = (text: string) => text.trim().toLocaleLowerCase();
  const known = new Map<string, { place: SavedPlace; number: string | null }[]>();
  const inList = (list: string) => {
    const key = plain(list);
    if (!known.has(key)) known.set(key, []);
    return known.get(key)!;
  };
  for (const place of saved) inList(place.list).push({ place, number: placeNumber(place.link ?? '') });
  const result: Sorted = { add: [], fix: [], lost: [] };
  for (const p of places) {
    const others = inList(p.list);
    const number = placeNumber(p.url);
    const name = plain(p.name);
    const old = others.find((o) => isSame(p, name, number, o.place, o.number))?.place;
    const spot = p.at ?? p.near;
    if (old) {
      if (old.rough && old.id && p.at) result.fix.push({ id: old.id, at: p.at });
    } else if (spot) {
      result.add.push(p);
      others.push({ place: { id: '', list: p.list, name: p.name, ...spot, rough: p.at ? null : 1 }, number });
    } else result.lost.push(p);
  }
  return result;
}

/** What to call a place in a search. Google adds slogans and towns to many names. */
export function searchNames(name: string): string[] {
  const short = name.split(/ [-–—|·•] | ?[|,(]/)[0].trim();
  return short.length > 3 && short !== name.trim() ? [name.trim(), short] : [name.trim()];
}
