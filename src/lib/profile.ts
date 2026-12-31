import { distance } from './geo';
import type { Ground, LngLat, Pt } from './types';

export type ProfileGround = Ground | 'unknown';

/** The heights along a route in even steps, small enough to keep one for every entry of a list. */
export interface Profile {
  /** Metres. */
  total: number;
  /** At the start, after each step, and at the end. Empty when no height is known. */
  heights: number[];
  /** What each step mostly leads over. Null if that is not known for any, as in imported routes and in what was recorded. */
  grounds: ProfileGround[] | null;
  /** The real ones, which can be between two steps, and how far along they are, from 0 to 1. */
  lowest: { height: number; at: number };
  highest: { height: number; at: number };
}

const NONE = { height: 0, at: 0 };

/** How far along each point is, in metres. */
export function along(points: Pt[]): number[] {
  let sum = 0;
  return points.map((p, i) => (sum += i ? distance(points[i - 1], p) : 0));
}

/** Null if there is no way at all. */
export function profileOf(points: Pt[], steps: number): Profile | null {
  const far = along(points);
  const total = far[far.length - 1] ?? 0;
  if (total === 0) return null;

  const known: { d: number; ele: number }[] = [];
  points.forEach((p, i) => p.ele !== null && known.push({ d: far[i], ele: p.ele }));
  const heights: number[] = [];
  if (known.length > 1) {
    for (let s = 0, k = 0; s <= steps; s++) {
      const d = (s / steps) * total;
      while (k < known.length - 2 && known[k + 1].d < d) k++;
      const [a, b] = [known[k], known[k + 1]];
      const share = b.d > a.d ? Math.min(1, Math.max(0, (d - a.d) / (b.d - a.d))) : 1;
      heights.push(a.ele + (b.ele - a.ele) * share);
    }
  }
  const best = (better: (a: number, b: number) => boolean) => {
    if (heights.length === 0) return NONE;
    const top = known.reduce((a, b) => (better(b.ele, a.ele) ? b : a));
    return { height: top.ele, at: top.d / total };
  };

  let grounds: ProfileGround[] | null = null;
  if (points.some((p) => p.way)) {
    grounds = [];
    for (let s = 0, k = 1; s < steps; s++) {
      const middle = ((s + 0.5) / steps) * total;
      while (k < points.length - 1 && far[k] < middle) k++;
      grounds.push(points[k].way?.ground ?? 'unknown');
    }
  }
  return { total, heights, grounds, lowest: best((a, b) => a < b), highest: best((a, b) => a > b) };
}

export interface Shape {
  ground: ProfileGround | null;
  line: string;
  /** What lies below the line. */
  area: string;
}

/** One shape for each kind of ground, so that there is little to draw. `y` says how high up on the picture a height is. */
export function shapesOf({ heights, grounds }: Pick<Profile, 'heights' | 'grounds'>, x: (share: number) => number, y: (height: number) => number, bottom: number): Shape[] {
  const steps = heights.length - 1;
  const point = (i: number) => `${x(i / steps).toFixed(1)},${y(heights[i]).toFixed(1)}`;
  const shapes = new Map<ProfileGround | null, Shape>();
  for (let from = 0; from < steps;) {
    const ground = grounds?.[from] ?? null;
    let to = from + 1;
    while (to < steps && (grounds?.[to] ?? null) === ground) to++;
    const line = Array.from({ length: to - from + 1 }, (_, i) => point(from + i)).join('L');
    const shape = shapes.get(ground) ?? { ground, line: '', area: '' };
    shape.line += `M${line}`;
    shape.area += `M${x(from / steps).toFixed(1)},${bottom}L${line}L${x(to / steps).toFixed(1)},${bottom}Z`;
    shapes.set(ground, shape);
    from = to;
  }
  return [...shapes.values()];
}

/** About 1 cm. */
const SAME = 1e-7;
/**
 * How far along each tapped point is, from 0 to 1. A line that was changed elsewhere may not go through all of them. Those are left out, as null.
 */
export function marksOf(waypoints: LngLat[], points: Pt[]): (number | null)[] {
  const far = along(points);
  const total = far[far.length - 1] || 1;
  let from = 0;
  return waypoints.map(([lng, lat]) => {
    const at = points.findIndex((p, i) => i >= from && Math.abs(p.lng - lng) < SAME && Math.abs(p.lat - lat) < SAME);
    if (at < 0) return null;
    from = at;
    return far[at] / total;
  });
}

/**
 * Which of the marks have enough room between them, by their position in the list. The start and the end always do, then come those in `first`, such as
 * the ends of days. `gap` is a part of the whole length.
 */
export function withRoom(marks: (number | null)[], gap: number, first: number[] = []): number[] {
  const ends = [marks.findIndex((m) => m !== null), marks.findLastIndex((m) => m !== null)].filter((i) => i >= 0);
  const taken = [...new Set(ends)];
  for (const i of [...first, ...marks.keys()]) {
    const mark = marks[i];
    if (mark === null || mark === undefined || taken.includes(i)) continue;
    if (taken.every((t) => Math.abs(marks[t]! - mark) >= gap)) taken.push(i);
  }
  return taken.sort((a, b) => a - b);
}

export interface Label {
  /** From 0 to 1. */
  at: number;
  text: string;
}
/** Of the small text, on average. A name that is a bit wider than thought is cut off. */
const LETTER = 6.6;
const SPACE = 12;

/** Puts names below a picture, in screen points. The first one begins at its left edge, the last one ends at its right edge. Others only appear where they fit, below their point. */
export function placeLabels(labels: Label[], width: number): (Label & { left: number; width: number })[] {
  const wide = ({ text }: Label) => Math.ceil(text.length * LETTER) + 4;
  const [first, last] = [labels[0], labels.length > 1 ? labels[labels.length - 1] : undefined];
  if (!first) return [];
  const half = (width - SPACE) / 2;
  // If one of them is short, the other one may be longer.
  const start = Math.min(wide(first), last ? Math.max(half, width - SPACE - wide(last)) : width);
  const placed = [{ ...first, left: 0, width: start }];
  if (!last) return placed;
  const end = Math.min(wide(last), width - SPACE - start);
  placed.push({ ...last, left: width - end, width: end });
  for (const label of labels.slice(1, -1)) {
    if (!label.text) continue;
    const own = wide(label);
    const x = label.at * width;
    const free = (left: number) => placed.every((p) => left >= p.left + p.width + SPACE || left + own + SPACE <= p.left);
    // Below its point, or a bit beside it, right next to another name.
    const left = [x - own / 2, ...placed.flatMap((p) => [p.left + p.width + SPACE, p.left - SPACE - own])]
      .filter((l) => l >= 0 && l + own <= width && l <= x && l + own >= x && free(l))
      .sort((a, b) => Math.abs(a + own / 2 - x) - Math.abs(b + own / 2 - x))[0];
    if (left !== undefined) placed.push({ ...label, left, width: own });
  }
  return placed.sort((a, b) => a.left - b.left);
}
