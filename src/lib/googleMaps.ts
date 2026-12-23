import { strFromU8, unzipSync } from 'fflate';
import { distance } from './geo';
import { cellCentre } from './s2';
import type { Place } from './types';

type Spot = { lat: number; lng: number };

export interface GooglePlace {
  list: string;
  name: string;
  note: string;
  url: string;
  /** Exact, or null if the export does not say. */
  at: Spot | null;
  /** Roughly where it is. Google's own codes are up to a few kilometres off, so never save this. */
  near: Spot | null;
}

/** How far a place can be from its rough position. */
export const NEAR = 10_000;

const MAPS_LINK = /^https?:\/\/((www\.|maps\.)?google\.[a-z.]+\/(maps|\?)|maps\.app\.goo\.gl\/|goo\.gl\/maps)/i;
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

/** One list. Column names are translated, so the link is what tells a place from other rows. */
function fromCsv(list: string, text: string): GooglePlace[] {
  return parseCsv(text).flatMap((row) => {
    const link = row.findIndex((c) => MAPS_LINK.test(c.trim()));
    if (link < 0) return [];
    const url = row[link].trim();
    const found = readLink(url);
    const name = (link > 0 && row[0].trim()) || (found.at ? coordinates(found.at) : '');
    const note = row.filter((_, i) => i !== link && (i > 0 || link === 0)).map((c) => c.trim()).filter(Boolean).join('\n');
    return [{ list, name, note, url, ...found }];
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
    return [{ list, name: name || coordinates(at!), note: string(p.Comment), url, at, near: at ?? link.near }];
  });
}

/** Reads the ZIP of Google Takeout, or one file out of it. Goes by content, since file names are translated. */
export function readExport(fileName: string, bytes: Uint8Array): GooglePlace[] {
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const files = isZip
    ? unzipSync(bytes, { filter: (f) => /\.(csv|json)$/i.test(f.name) && f.originalSize < MAX_FILE })
    : { [fileName]: bytes };
  return Object.entries(files).flatMap(([path, content]) => {
    const text = strFromU8(content).replace(/^\uFEFF/, '');
    const list = path.split('/').pop()!.replace(/\.\w+$/, '');
    return /^\s*\{/.test(text) ? fromJson(list, text) : fromCsv(list, text);
  });
}

/** True if this place is already among the saved ones. */
export function isSaved(place: GooglePlace, saved: Pick<Place, 'name' | 'lat' | 'lng'>[]): boolean {
  const name = place.name.toLocaleLowerCase();
  return saved.some((s) => {
    const same = s.name.toLocaleLowerCase() === name;
    if (place.at) return distance(place.at, s) < (same ? 500 : 5);
    return same && (!place.near || distance(place.near, s) < NEAR);
  });
}

/** Leaves out places that are saved already, or twice in the export. */
export function onlyNew(places: GooglePlace[], saved: Pick<Place, 'name' | 'lat' | 'lng'>[]): GooglePlace[] {
  const known = [...saved];
  const links = new Set<string>();
  return places.filter((p) => {
    if (isSaved(p, known) || (p.url && links.has(p.url))) return false;
    if (p.at) known.push({ name: p.name, ...p.at });
    if (p.url) links.add(p.url);
    return true;
  });
}
