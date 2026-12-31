import rings from '../../assets/photo-areas.json';
import { isInside, nextAreas, touches } from './areas';
import type { Box } from './tiles';
import type { LngLat } from './types';

/** Italy is photographed in three parts, one each year. Beyond their part the photos are transparent, so they can lie on each other. */
const ITALY = ['italy2022', 'italy2023', 'italy2024'] as const;
/** Where photos are sharp enough to see paths. The first match counts. */
export const PHOTO_AREAS = ['swiss', 'austria', 'southTyrol', 'france', ...ITALY, 'others'] as const;
export type PhotoArea = (typeof PHOTO_AREAS)[number];
export const isItaly = (area: string) => area.startsWith('italy');

const isIn = (key: PhotoArea, at: LngLat) => rings[key].some((ring) => isInside(ring, at));
/** The area with sharp photos at this place, or null. */
export const areaAt = (at: LngLat): PhotoArea | null => PHOTO_AREAS.find((key) => isIn(key, at)) ?? null;
const italyIn = (box: Box): PhotoArea[] => ITALY.filter((key) => rings[key].some((ring) => touches(ring, box)));

/** From this zoom on, the sharp photos are shown instead of the ones from space. */
export const SHARP_ZOOM = 10;

/**
 * Whose photos to show, as text: those of the country in the middle of the map, or nothing where only the ones from space are left. In Italy
 * it can be several, like at the Marmolada.
 */
export function nextPhotos(now: string, center: LngLat, box: Box | null, zoom: number): string {
  const area = areaAt(center);
  if (!area || !isItaly(area)) return area ?? '';
  // From far away none of them is on the map.
  if (!box || zoom < SHARP_ZOOM) return now.includes(area) ? now : area;
  return nextAreas(isItaly(now) ? now : null, box, ITALY, italyIn);
}

/**
 * The photos to save on the phone for these places, or null: they have to lie in one country. `others` is a free server for looking at the
 * map, which asks not to load large areas in advance.
 */
export function photosToSave(points: { lat: number; lng: number }[]): string | null {
  if (points.length === 0) return null;
  const at = points.map((p): LngLat => [p.lng, p.lat]);
  const country = PHOTO_AREAS.find((key) => key !== 'others' && !isItaly(key) && at.every((p) => isIn(key, p)));
  if (country) return country;
  if (!at.every((p) => ITALY.some((key) => isIn(key, p)))) return null;
  return ITALY.filter((key) => at.some((p) => isIn(key, p))).join(' ');
}
