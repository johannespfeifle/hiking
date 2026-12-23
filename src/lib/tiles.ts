import { bounds } from './geo';

export type Box = [west: number, south: number, east: number, north: number];

/** The area around some points, with a margin in metres for detours. */
export function boxAround(points: { lat: number; lng: number }[], margin: number): Box {
  const [w, s, e, n] = bounds(points)!;
  const lat = margin / 111195;
  const lng = lat / Math.cos((((s + n) / 2) * Math.PI) / 180);
  return [w - lng, s - lat, e + lng, n + lat];
}

export function countTiles([w, s, e, n]: Box, from: number, to: number): number {
  let sum = 0;
  for (let z = from; z <= to; z++) {
    const size = 2 ** z;
    const x = (lng: number) => Math.floor(((lng + 180) / 360) * size);
    const y = (lat: number) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * size);
    sum += (x(e) - x(w) + 1) * (y(s) - y(n) + 1);
  }
  return sum;
}

/** The closest zoom that stays within `limit` images for all areas together. */
export function bestZoom(boxes: Box[], from: number, wanted: number, limit: number): number {
  let zoom = wanted;
  while (zoom > from && boxes.reduce((sum, b) => sum + countTiles(b, from, zoom), 0) > limit) zoom--;
  return zoom;
}
