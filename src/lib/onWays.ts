import type { TrackPoint } from './types';
import { TRAIL_ZOOM, squaresAround, type LoadSquare, type Square } from './trails';
import { readWay } from './ways';

// Where GPS is weak, in a forest or between houses, it is off to the same side for minutes, and nothing in it shows that. But the map knows where the
// ways are, so they count as a second measurement.

/** How far from the line on the map people walk, in metres: trails are drawn from GPS and pictures from the air, and streets have two sides. */
const TRAIL = 2.5;
const STREET = 5;
/** So much of the error that the phone tells is left after lib/clean.ts, and never less than this. */
const LEFT = 0.5;
const BEST = 2;
/** The line points about so far beside the way, in degrees. */
const BESIDE = 20;
/** A way never moves a point further than this, in metres. And it does nothing if GPS is this exact, and everything it may from the second on. */
const PULL = 3;
const EXACT = [5, 10];
/** Ways further away are never looked at, in metres. */
const REACH = 40;
/** How unlikely a way may be before the person was rather on none, as half the square of how many times further off it is than usual. */
const NONE = 2;
/** How unlikely it is that someone leaves a way or comes to one at a certain point. */
const SWITCH = 7;
/** So many metres longer or shorter than the line may the way between two points be. */
const DETOUR = 6;
/** So many metres of points count as one, because GPS is off to the same side for a while. */
const SAME = 20;
/** The points so many metres before and after one move by about as much. */
const SOFT = 5;
/** More ways than this are never near enough at once. */
const MOST = 6;
/** Milliseconds of work, after which the app may draw and react. */
const TURN = 24;

type Pair = [east: number, north: number];
interface Edge {
  points: Pair[];
  /** Metres from its first point to each one. */
  at: number[];
  from: number;
  to: number;
  inexact: number;
}
/** Where the person may have been at some point: on this edge, or on no way at all. */
interface Option {
  edge: Edge | null;
  at: number;
  /** How far the point has to move to be there. */
  shift: Pair;
  /** How unlikely that is, as a negative logarithm. */
  cost: number;
  /** How much the way counts, compared with GPS. */
  weight: number;
}

const CELL = 50;
const cellOf = (x: number, y: number) => `${Math.floor(x / CELL)} ${Math.floor(y / CELL)}`;
function addTo<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const known = map.get(key);
  if (known) known.push(value);
  else map.set(key, [value]);
}

/** The ways close to the line, by where they are and by where they end. `place` turns a position in a square into metres. */
function waysNear(line: Pair[], squares: Square[], place: (x: number, y: number) => Pair) {
  const near = new Set<string>();
  for (const [x, y] of line) for (const i of [-CELL, 0, CELL]) for (const k of [-CELL, 0, CELL]) near.add(cellOf(x + i, y + k));
  const cells = new Map<string, [Edge, number][]>();
  const nodes = new Map<number, Edge[]>();
  const known = new Set<string>();
  for (const { edges, shape, px, py, kind, tags } of squares) {
    const inexact = tags.map((t) => (['minor', 'road', 'main'].includes(readWay(t)?.type ?? '') ? STREET : TRAIL));
    for (let e = 0; e < edges; e++) {
      const [start, end] = [shape[e], shape[e + 1] - 1];
      const points = [place(px[start], py[start])];
      const at = [0];
      const spans: [string, number][] = [];
      for (let i = start + 1; i <= end; i++) {
        const [ax, ay] = points.at(-1)!;
        const [bx, by] = place(px[i], py[i]);
        const long = Math.hypot(bx - ax, by - ay);
        const steps = Math.ceil(long / (CELL / 2)) || 1;
        let last = '';
        for (let s = 0; s <= steps; s++) {
          const cell = cellOf(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps);
          if (cell === last || !near.has(cell)) continue;
          spans.push([(last = cell), points.length]);
        }
        points.push([bx, by]);
        at.push(at.at(-1)! + long);
      }
      if (spans.length === 0) continue;
      // Those that cross the border of a square are in both.
      const key = [px[start], py[start], px[end], py[end], points.length].join(' ');
      if (known.has(key)) continue;
      known.add(key);
      const nodeOf = (i: number) => (py[i] + 9e6) * 36e6 + px[i] + 18e6;
      const edge: Edge = { points, at, from: nodeOf(start), to: nodeOf(end), inexact: inexact[kind[e]] };
      for (const [cell, i] of spans) addTo(cells, cell, [edge, i]);
      addTo(nodes, edge.from, edge);
      addTo(nodes, edge.to, edge);
    }
  }
  return { cells, nodes };
}

/** How far it is from one option to another along the ways, or Infinity if that is more than `most`. */
function metresAlong(a: Option, b: Option, nodes: Map<number, Edge[]>, most: number): number {
  let best = a.edge === b.edge ? Math.abs(a.at - b.at) : Infinity;
  const ends = ({ edge, at }: Option): [number, number][] => [[edge!.from, at], [edge!.to, edge!.at.at(-1)! - at]];
  const goals = ends(b);
  const open = ends(a).filter(([, d]) => d <= most);
  const done = new Map<number, number>();
  while (open.length > 0) {
    open.sort((x, y) => y[1] - x[1]);
    const [node, d] = open.pop()!;
    if (d >= best || (done.get(node) ?? Infinity) <= d) continue;
    done.set(node, d);
    for (const [goal, rest] of goals) if (goal === node) best = Math.min(best, d + rest);
    for (const edge of nodes.get(node) ?? []) {
      const next = d + edge.at.at(-1)!;
      if (next <= most) open.push([edge.from === node ? edge.to : edge.from, next]);
    }
  }
  return best;
}

/** How unlikely it is that one of them is true. */
const anyOf = (costs: number[]) => {
  const low = Math.min(...costs);
  return low - Math.log(costs.reduce((sum, c) => sum + Math.exp(low - c), 0));
};

/**
 * Moves the points of a line towards the ways on the map, where the person was probably on them: if they are near, go in the same direction, and if one
 * can get there from the point before. That is a hidden Markov model, as usual for putting tracks on maps. But nothing snaps: a way only counts where GPS
 * was weak, and only a little, and whoever was on none stays where GPS says. `load` throws without a connection.
 */
export async function onWays<P extends Pick<TrackPoint, 'lat' | 'lng' | 'accuracy'>>(track: P[], load: LoadSquare): Promise<P[]> {
  if (track.length < 3) return track;
  let turn = Date.now();
  const rest = async () => {
    if (Date.now() - turn < TURN) return;
    await new Promise((ok) => setTimeout(ok, 0));
    turn = Date.now();
  };
  const [from] = track;
  const toNorth = 111_195;
  const toEast = toNorth * Math.cos((from.lat * Math.PI) / 180);
  const line = track.map((p): Pair => [(p.lng - from.lng) * toEast, (p.lat - from.lat) * toNorth]);
  const wanted = new Map<string, [number, number]>();
  for (const p of track) for (const [x, y] of squaresAround([p.lng, p.lat], REACH)) wanted.set(`${TRAIL_ZOOM}/${x}/${y}`, [x, y]);
  const squares: Square[] = [];
  for (const [x, y] of wanted.values()) {
    const square = await load(x, y);
    if (square) squares.push(square);
  }
  if (squares.length === 0) return track;
  const { cells, nodes } = waysNear(line, squares, (x, y) => [(x / 1e5 - from.lng) * toEast, (y / 1e5 - from.lat) * toNorth]);

  /** Metres from the point before. */
  const steps = line.map(([x, y], i) => (i === 0 ? 0 : Math.hypot(x - line[i - 1][0], y - line[i - 1][1])));
  const optionsAt = (i: number): Option[] => {
    const [x, y] = line[i];
    const count = Math.min(1, ((steps[i] || steps[i + 1]) + (steps[i + 1] ?? steps[i])) / 2 / SAME);
    const exact = Math.max(BEST, LEFT * (track[i].accuracy ?? 10));
    // The direction over some metres around it.
    let [a, b] = [i, i];
    while (a > 0 && Math.hypot(line[a][0] - x, line[a][1] - y) < 8) a--;
    while (b < line.length - 1 && Math.hypot(line[b][0] - x, line[b][1] - y) < 8) b++;
    const direction = Math.atan2(line[b][1] - line[a][1], line[b][0] - line[a][0]);
    const best = new Map<Edge, Option>();
    for (const g of [-CELL, 0, CELL]) {
      for (const h of [-CELL, 0, CELL]) {
        for (const [edge, k] of cells.get(cellOf(x + g, y + h)) ?? []) {
          const [[ax, ay], [bx, by]] = [edge.points[k - 1], edge.points[k]];
          const [dx, dy] = [bx - ax, by - ay];
          const long = Math.hypot(dx, dy);
          const part = long && Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long ** 2));
          const shift: Pair = [ax + part * dx - x, ay + part * dy - y];
          const far = Math.hypot(...shift);
          if (far > REACH) continue;
          const noise = Math.hypot(exact, edge.inexact);
          // People go both ways.
          const beside = (Math.abs(Math.sin(Math.atan2(dy, dx) - direction)) * 180) / Math.PI;
          const cost = (count * ((far / noise) ** 2 + (beside / BESIDE) ** 2)) / 2;
          if (cost < (best.get(edge)?.cost ?? Infinity)) best.set(edge, { edge, at: edge.at[k - 1] + part * long, shift, cost, weight: (exact / noise) ** 2 });
        }
      }
    }
    const ways = [...best.values()].sort((p, q) => p.cost - q.cost).slice(0, MOST);
    return [...ways, { edge: null, at: 0, shift: [0, 0], cost: count * NONE, weight: 0 }];
  };
  const change = (before: Option, now: Option, step: number) => {
    if (!before.edge || !now.edge) return before.edge === now.edge ? 0 : SWITCH;
    return Math.abs(metresAlong(before, now, nodes, 2 * step + 30) - step) / DETOUR;
  };

  // How likely each option is by all points before it, and then also by all points after it.
  const options = [optionsAt(0)];
  const changes: number[][][] = [[]];
  const before = [options[0].map((o) => o.cost)];
  for (let i = 1; i < line.length; i++) {
    options[i] = optionsAt(i);
    changes[i] = options[i - 1].map((a) => options[i].map((b) => change(a, b, steps[i])));
    const costs = options[i].map((b, k) => b.cost + anyOf(before[i - 1].map((c, j) => c + changes[i][j][k])));
    const low = Math.min(...costs);
    before[i] = costs.map((c) => c - low);
    await rest();
  }
  const shifts: Pair[] = [];
  let after = options.at(-1)!.map(() => 0);
  for (let i = line.length - 1; i >= 0; i--) {
    const costs = before[i].map((c, k) => c + after[k]);
    const all = anyOf(costs);
    shifts[i] = [0, 0];
    options[i].forEach(({ shift, weight }, k) => {
      const likely = Math.exp(all - costs[k]);
      shifts[i][0] += likely * weight * shift[0];
      shifts[i][1] += likely * weight * shift[1];
    });
    const rough = ((track[i].accuracy ?? EXACT[1]) - EXACT[0]) / (EXACT[1] - EXACT[0]);
    const less = Math.min(1, Math.max(0, rough)) * Math.min(1, PULL / (Math.hypot(...shifts[i]) || 1));
    shifts[i] = [shifts[i][0] * less, shifts[i][1] * less];
    if (i === 0) break;
    const ahead = options[i - 1].map((_, j) => anyOf(options[i].map((b, k) => changes[i][j][k] + b.cost + after[k])));
    const low = Math.min(...ahead);
    after = ahead.map((c) => c - low);
    await rest();
  }

  return track.map((p, i) => {
    let [x, y] = shifts[i];
    let sum = 1;
    for (const by of [-1, 1]) {
      let far = 0;
      for (let k = i + by; k >= 0 && k < line.length; k += by) {
        far += steps[Math.max(k, k - by)];
        const counts = Math.exp(-((far / SOFT) ** 2) / 2);
        if (counts < 0.05) break;
        x += counts * shifts[k][0];
        y += counts * shifts[k][1];
        sum += counts;
      }
    }
    return { ...p, lat: p.lat + y / sum / toNorth, lng: p.lng + x / sum / toEast };
  });
}
