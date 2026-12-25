import { bounds } from './geo';

export type Box = [west: number, south: number, east: number, north: number];

/** The area around some points, with a margin in metres for detours. */
export function boxAround(points: { lat: number; lng: number }[], margin: number): Box {
  const [w, s, e, n] = bounds(points)!;
  const lat = margin / 111195;
  const lng = lat / Math.cos((((s + n) / 2) * Math.PI) / 180);
  return [w - lng, s - lat, e + lng, n + lat];
}

/** Moving more pins than this along with the map takes noticeable work. */
export const MANY_PINS = 60;

/** All points if there are few. Otherwise the ones in view and one screen around it, so that dragging the map does not show gaps. */
export function pinsNear<T extends { lat: number; lng: number }>(points: T[], view: Box | null, keep: (p: T) => boolean): T[] {
  if (!view || points.length <= MANY_PINS) return points;
  const [w, s, e, n] = view;
  const x = e - w;
  const y = n - s;
  return points.filter((p) => (p.lng >= w - x && p.lng <= e + x && p.lat >= s - y && p.lat <= n + y) || keep(p));
}

/** Position on the square world map of the web, from 0 to 1. */
export const worldX = (lng: number) => (lng + 180) / 360;
export const worldY = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;

/** The squares of this zoom that cover an area, from its middle outwards. Null if there are more than `max`. */
export function squaresIn([w, s, e, n]: Box, zoom: number, max: number): string[] | null {
  const size = 2 ** zoom;
  const [left, right, top, bottom] = [worldX(w), worldX(e), worldY(n), worldY(s)].map((v) => v * size);
  const [x0, x1, y0, y1] = [left, right, top, bottom].map(Math.floor);
  if (!((x1 - x0 + 1) * (y1 - y0 + 1) <= max)) return null;
  const squares: { key: string; far: number }[] = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      squares.push({ key: `${x}/${y}`, far: Math.hypot(x + 0.5 - (left + right) / 2, y + 0.5 - (top + bottom) / 2) });
    }
  }
  return squares.sort((a, b) => a.far - b.far).map((q) => q.key);
}

const lngAt = (x: number) => x * 360 - 180;
const latAt = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

/** Where the middle of the map has to be, so that a spot is seen this many screen points away from it. */
export function middleFor([lng, lat]: [number, number], zoom: number, [x, y]: [number, number]): [number, number] {
  const size = 512 * 2 ** zoom;
  return [lngAt(worldX(lng) - x / size), latAt(worldY(lat) - y / size)];
}

/** Which side of a name is at its place: `top` hangs below it, `bottom-left` starts above it and goes to the right. */
export type NameSide = `${'top' | 'bottom'}${'' | '-left' | '-right'}`;
const NAME = { width: 270, height: 80 }; // the largest name, in screen points

/** Keeps the name of a tapped place on the screen, if the place is close to an edge. `top` is what the clock covers. */
export function nameSide([lng, lat]: [number, number], view: { center: number[]; zoom: number }, screen: { width: number; height: number; top: number }): NameSide {
  const size = 512 * 2 ** view.zoom;
  const x = screen.width / 2 + (worldX(lng) - worldX(view.center[0])) * size;
  const y = screen.height / 2 + (worldY(lat) - worldY(view.center[1])) * size;
  const across = x < NAME.width / 2 ? '-left' : x > screen.width - NAME.width / 2 ? '-right' : '';
  return `${y < screen.top + NAME.height ? 'top' : 'bottom'}${across}`;
}

export function squareBox(square: string, zoom: number): Box {
  const [x, y] = square.split('/').map(Number);
  const lng = (at: number) => lngAt(at / 2 ** zoom);
  const lat = (at: number) => latAt(at / 2 ** zoom);
  return [lng(x), lat(y + 1), lng(x + 1), lat(y)];
}

const GAP = 44; // screen points, so that every one can be tapped

/** Leaves out points that are too close to one that comes before them. Zooming in brings them back. */
export function spread<T extends { lat: number; lng: number }>(points: T[], zoom: number): T[] {
  const scale = (512 * 2 ** zoom) / GAP;
  const taken = new Map<string, { x: number; y: number }>();
  return points.filter((p) => {
    const [x, y] = [worldX(p.lng) * scale, worldY(p.lat) * scale];
    const [column, row] = [Math.floor(x), Math.floor(y)];
    for (let i = column - 1; i <= column + 1; i++) {
      for (let k = row - 1; k <= row + 1; k++) {
        const other = taken.get(`${i}/${k}`);
        if (other && ((i === column && k === row) || Math.hypot(other.x - x, other.y - y) < 1)) return false;
      }
    }
    taken.set(`${column}/${row}`, { x, y });
    return true;
  });
}

/** Images needed to show an area at these zooms. */
export function countTiles([w, s, e, n]: Box, from: number, to: number): number {
  let sum = 0;
  for (let z = from; z <= to; z++) {
    // The map takes images of 256 px from one level deeper, which are four times as many.
    const size = 2 ** (z + 1);
    const x = (lng: number) => Math.floor(worldX(lng) * size);
    const y = (lat: number) => Math.floor(worldY(lat) * size);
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
