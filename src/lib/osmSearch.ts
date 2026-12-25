import { distance } from './geo';

export type Spot = { lat: number; lng: number };

/** Asks the search of OpenStreetMap, which knows summits, huts and passes. With `near`, only within that many metres. */
export function osmSearchUrl(text: string, near?: Spot & { within: number }, limit = 1): string {
  let area = '';
  if (near) {
    const lat = near.within / 111_200;
    const lng = lat / Math.max(0.05, Math.cos((near.lat * Math.PI) / 180));
    area = `&bounded=1&viewbox=${[near.lng - lng, near.lat + lat, near.lng + lng, near.lat - lat].map((v) => v.toFixed(5)).join(',')}`;
  }
  return `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${limit}&q=${encodeURIComponent(text)}${area}`;
}

/** The first hit of an answer, or null. */
export function readOsmHit(answer: unknown): Spot | null {
  const hit = Array.isArray(answer) ? answer[0] : null;
  const spot = { lat: Number(hit?.lat), lng: Number(hit?.lon) };
  return hit && Number.isFinite(spot.lat) && Number.isFinite(spot.lng) ? spot : null;
}

/** Kinds of which several with the same name can be near each other. */
const MANY = new Set(['shop', 'amenity', 'office', 'healthcare', 'craft']);

/** Where a place with this name must be, or null if that is not sure. A street says little, since it is what is found for unknown house numbers. */
export function readSureHit(answer: unknown, near: Spot, within: number): Spot | null {
  const hits = (Array.isArray(answer) ? answer : []).flatMap((hit) => {
    const at = readOsmHit([hit]);
    return at && hit.category !== 'highway' && distance(at, near) <= within ? [{ at, kind: hit.category }] : [];
  });
  if (hits.length === 0) return null;
  const alone = hits.every((h) => distance(h.at, hits[0].at) < 300);
  return alone || !MANY.has(hits[0].kind) ? hits[0].at : null;
}

/** Summits and huts are found by what they are. Asking what is at a spot gives names of streams and ridges instead. */
export const osmKindUrl = (kind: 'natural=peak' | 'tourism=alpine_hut', spot: Spot, within: number) =>
  osmSearchUrl(`[${kind}]`, { ...spot, within }, 5);

/** The name of the nearest hit within so many metres, or null. The answer puts the best known one first. */
export function readNearestName(answer: unknown, spot: Spot, within: number): string | null {
  let best: { name: string; far: number } | null = null;
  for (const hit of Array.isArray(answer) ? answer : []) {
    const at = readOsmHit([hit]);
    const name = typeof hit?.name === 'string' ? hit.name.trim() : '';
    const far = at ? distance(at, spot) : Infinity;
    if (name && far <= within && (!best || far < best.far)) best = { name, far };
  }
  return best?.name ?? null;
}

export const osmTownUrl = ({ lat, lng }: Spot) =>
  `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&layer=address&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}`;

/** The village or town that a spot belongs to, or null. */
export function readTown(answer: any): string | null {
  const a = answer?.address;
  return a?.village ?? a?.town ?? a?.city ?? a?.municipality ?? a?.hamlet ?? null;
}
