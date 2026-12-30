import { distance } from './geo';
import type { Pt } from './types';

/**
 * How many metres it goes up and down. There is no standard for this. The rule here is the one OsmAnd describes: first the real high and low
 * points are looked for, then the differences between them are added up. https://osmand.net/docs/technical/algorithms/calculate-uphill-slope
 * Smaller dips and bumps do not count, in metres. OsmAnd takes 7. Strava takes 2 with a barometer and 10 without one:
 * https://support.strava.com/hc/en-us/articles/115001294564
 */
export const TURN = {
  /** For lines that lie on the trail, and for the barometer. On 20 real routes at most 8 m from what official heights say. */
  exact: 5,
  /** For the heights of the ground below recorded points, which are some metres beside the trail. */
  beside: 7,
  gps: 10,
};

export interface Climbs {
  /** Metres up and down until each point. */
  up: number[];
  down: number[];
}

export function climbs(heights: number[], turn = TURN.exact): Climbs {
  // Where it goes from up to down or back.
  const turns: number[] = [];
  let [top, bottom, direction] = [0, 0, 0];
  heights.forEach((h, i) => {
    if (direction >= 0 && h > heights[top]) top = i;
    if (direction <= 0 && h < heights[bottom]) bottom = i;
    if (direction <= 0 && h - heights[bottom] >= turn) {
      turns.push(bottom);
      [direction, top] = [1, i];
    } else if (direction >= 0 && heights[top] - h >= turn) {
      turns.push(top);
      [direction, bottom] = [-1, i];
    }
  });
  if (direction) turns.push(direction > 0 ? top : bottom);

  const up = heights.map(() => 0);
  const down = heights.map(() => 0);
  let leg = 0;
  let furthest = heights[turns[0]];
  for (let i = 1; i < heights.length; i++) {
    [up[i], down[i]] = [up[i - 1], down[i - 1]];
    if (i > turns[leg + 1]) furthest = heights[turns[++leg]];
    if (i <= turns[leg] || leg + 1 >= turns.length) continue;
    const rises = heights[turns[leg + 1]] > heights[turns[leg]];
    if (rises && heights[i] > furthest) up[i] += heights[i] - furthest;
    if (!rises && heights[i] < furthest) down[i] += furthest - heights[i];
    furthest = rises ? Math.max(furthest, heights[i]) : Math.min(furthest, heights[i]);
  }
  return { up, down };
}

/** The window shrinks evenly near the ends, so start and end heights stay exact. */
export function smooth(values: number[], radius: number): number[] {
  return values.map((_, i) => {
    const r = Math.min(radius, i, values.length - 1 - i);
    let sum = 0;
    for (let k = i - r; k <= i + r; k++) sum += values[k];
    return sum / (2 * r + 1);
  });
}

/** The middle one of five heights in a row. Unlike an average, a single wrong height changes nothing. */
export const withoutJumps = (values: number[]): number[] =>
  values.map((v, i) => (i < 2 || i > values.length - 3 ? v : values.slice(i - 2, i + 3).sort((a, b) => a - b)[2]));

const STEP = 10; // m

/**
 * Climbs along a route, whose points can be close together or far apart. Read every 10 m, so that this makes no difference. The path itself
 * is flatter than the slope beside it, on which the drawn line may lie, so each height is the average of 30 m of the way.
 * Null if there are no heights.
 */
export function climbsAlong(points: Pt[]): Climbs | null {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + distance(points[i - 1], points[i]));
  const known = points.flatMap((p, i) => (p.ele === null ? [] : [{ at: at[i], ele: p.ele }]));
  if (known.length < 2) return null;
  const heights: number[] = [];
  let next = 1;
  const last = known[known.length - 1];
  for (let d = known[0].at; d < last.at; d += STEP) {
    while (known[next].at < d) next++;
    const [a, b] = [known[next - 1], known[next]];
    heights.push(a.ele + ((b.ele - a.ele) * (d - a.at)) / (b.at - a.at || 1));
  }
  heights.push(last.ele);
  const { up, down } = climbs(smooth(heights, 1));
  const read = (values: number[], d: number) => {
    const x = Math.min(values.length - 1, Math.max(0, (d - known[0].at) / STEP));
    const i = Math.floor(x);
    return values[i] + ((values[i + 1] ?? values[i]) - values[i]) * (x - i);
  };
  // The last step is shorter than the others.
  const all = (values: number[]) => at.map((d) => (d >= last.at ? values[values.length - 1] : read(values, d)));
  return { up: all(up), down: all(down) };
}
