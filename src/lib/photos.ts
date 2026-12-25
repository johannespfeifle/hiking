import areas from '../../assets/photo-areas.json';
import type { LngLat } from './types';

/** Countries whose photos are sharp enough to see paths, and where they are. The first match counts. */
export const PHOTO_AREAS = ['swiss', 'austria', 'southTyrol', 'france'] as const;
export type PhotoArea = (typeof PHOTO_AREAS)[number];

export function isInside(ring: number[][], [lng, lat]: LngLat): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[j];
    if (y1 > lat !== y2 > lat && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

export const isIn = (key: PhotoArea, at: LngLat) => areas[key].some((ring) => isInside(ring, at));

/** The country with sharp photos at this place, or null. */
export const photoArea = (at: LngLat): PhotoArea | null =>
  PHOTO_AREAS.find((key) => isIn(key, at)) ?? null;

/** The one country with sharp photos that has all of these points, or null. */
export function photoAreaOf(points: { lat: number; lng: number }[]): PhotoArea | null {
  if (points.length === 0) return null;
  return PHOTO_AREAS.find((key) => points.every((p) => isIn(key, [p.lng, p.lat]))) ?? null;
}
