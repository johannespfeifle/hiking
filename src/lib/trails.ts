import { inflateSync } from 'fflate';
import { NoPathError } from './brouter';
import { squareBox, worldX, worldY } from './tiles';
import type { LngLat, Pt, Sport, Way } from './types';
import { readWay } from './ways';

// Finds the way along trails inside the app. The network of ways comes in squares made by scripts/trails, with the same costs for each way
// as the server of BRouter uses, so both give the same routes. Without waiting for a busy server, this takes less than a second.

export const TRAIL_ZOOM = 11;
const SIZE = 2 ** TRAIL_ZOOM;
/** Positions are whole numbers of 1/100000 degrees, about 1 m. */
const UNIT = 1e5;
const METRES = 1.1132; // for each unit to the north

/**
 * What a metre up and a metre down cost, like so many metres of road or path. They take as long as 7.7 and 2.3 m of a flat path (see `SPORTS`), and those
 * cost 1.7 each. BRouter only looks at the ways, and went over the mountains instead of through the valley.
 */
const UP = 13;
const DOWN = 4;

/** What the files do not know, because their costs are the ones for walking. */
interface Taste {
  up: number;
  down: number;
  /** How many times as unpleasant as for walking a way is. */
  way: (tags: string) => number;
}
const TASTES: Partial<Record<Sport, Taste>> = {
  /**
   * Runners like soft ground that they can run on: paths and tracks of gravel or earth. Steep and stony trails are for walking, and so are steps.
   * On 60 random pairs of points, half of the ways were others than for walking, with 25 instead of 28 % on hard ground. Stronger numbers hardly changed that, and made the ways longer.
   */
  // Its files are made for bikes. 100 m up take as long as 1.8 km, see `SPORTS`.
  ride: { up: 22, down: 2, way: () => 1 },
  run: {
    up: 30,
    down: 6,
    way: (tags) => {
      const way = readWay(tags);
      if (!way || tags.includes('highway=steps')) return 2;
      if (way.type === 'mountain') return tags.includes('sac_scale=mountain_hiking') ? 2 : 4;
      if (way.ground === 'paved') return 1.6;
      return way.type === 'track' ? 0.8 : 1;
    },
  },
};

/** There are no squares for some part of the way, so somebody else has to find it. */
export class OutsideError extends Error {}

export interface Square {
  /** Everything inside of it belongs to this square. Ways that cross the border are in both. */
  box: [west: number, south: number, east: number, north: number];
  /** Metres for each unit to the east. */
  east: number;
  nodes: number;
  x: Int32Array;
  y: Int32Array;
  /** Nodes with the same number are connected with each other, maybe through other squares. */
  piece: Uint32Array;
  edges: number;
  from: Int32Array;
  to: Int32Array;
  kind: Uint16Array;
  /** Of each edge: how long it is, and how far it goes up and down from its first to its last end. */
  metres: Float32Array;
  up: Uint16Array;
  down: Uint16Array;
  /** Made when somebody first looks for a way by this sport. */
  costs: Partial<Record<Sport, Costs>>;
  /** The points of edge e are number shape[e] to shape[e + 1] - 1, with both ends. */
  shape: Uint32Array;
  px: Int32Array;
  py: Int32Array;
  /** The edges at node n are links[first[n]] to links[first[n + 1] - 1]. */
  first: Uint32Array;
  links: Uint32Array;
  /** What a metre of each kind of way costs, forth and back. Only for bikes this is not the same, because of one-way streets. */
  factors: number[];
  factorsBack: number[];
  tags: string[];
  /** Number of a node by its position. Made when a way from another square arrives. */
  index?: Map<number, number>;
  /** Where the climbs begin in the file, for scripts/trails, and whether there are any. Files from before 2027 have none. */
  climbs: number;
  hasClimbs: boolean;
}

/** What each edge costs from its first to its last end, and back: metres, multiplied by how unpleasant the way is, and the climb. */
interface Costs {
  forth: Float64Array;
  back: Float64Array;
}

export function costsOf(square: Square, sport: Sport): Costs {
  const known = square.costs[sport];
  if (known) return known;
  const { edges, metres, up, down, kind, tags } = square;
  const taste = TASTES[sport];
  const [climb, fall] = taste ? [taste.up, taste.down] : [UP, DOWN];
  // The search counts on it that no way costs less than its length.
  const each = (factors: number[]) => (taste ? factors.map((f, i) => Math.max(1, f * taste.way(tags[i]))) : factors);
  const forth = each(square.factors);
  const back = each(square.factorsBack);
  const costs = { forth: new Float64Array(edges), back: new Float64Array(edges) };
  for (let i = 0; i < edges; i++) {
    costs.forth[i] = metres[i] * forth[kind[i]] + climb * up[i] + fall * down[i];
    costs.back[i] = metres[i] * back[kind[i]] + climb * down[i] + fall * up[i];
  }
  return (square.costs[sport] = costs);
}

const keyOf = (x: number, y: number) => (y + 90 * UNIT) * 360 * UNIT + x + 180 * UNIT;

export function readSquare(packed: Uint8Array, x: number, y: number): Square {
  const data = inflateSync(packed);
  let at = 0;
  const number = () => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = data[at++];
      value |= (byte & 127) << shift;
      if (byte < 128) return value >>> 0;
    }
  };
  const signed = () => {
    const v = number();
    return (v >>> 1) ^ -(v & 1);
  };
  const version = number();
  if (version !== 1 && version !== 2) throw new Error('Unknown format of the trails');
  const factors: number[] = [];
  const factorsBack: number[] = [];
  const tags: string[] = [];
  for (let i = number(); i > 0; i--) {
    factors.push(number() / 100);
    factorsBack.push(version === 2 ? number() / 100 : factors.at(-1)!);
    const end = number() + at;
    let text = '';
    while (at < end) text += String.fromCharCode(data[at++]);
    tags.push(text);
  }

  const [w, s, e, n] = squareBox(`${x}/${y}`, TRAIL_ZOOM);
  const nodes = number();
  const edges = number();
  const square: Square = {
    box: [w * UNIT, s * UNIT, e * UNIT, n * UNIT],
    east: Math.cos((((s + n) / 2) * Math.PI) / 180) * METRES,
    nodes, edges, factors, factorsBack, tags,
    x: new Int32Array(nodes),
    y: new Int32Array(nodes),
    piece: new Uint32Array(nodes),
    from: new Int32Array(edges),
    to: new Int32Array(edges),
    kind: new Uint16Array(edges),
    metres: new Float32Array(edges),
    up: new Uint16Array(edges),
    down: new Uint16Array(edges),
    costs: {},
    shape: new Uint32Array(edges + 1),
    px: new Int32Array(0),
    py: new Int32Array(0),
    first: new Uint32Array(nodes + 1),
    links: new Uint32Array(edges * 2),
    climbs: 0,
    hasClimbs: false,
  };
  // Every point takes at least two bytes, but the ends are not all written.
  const px = new Int32Array((data.length - at) / 2 + edges * 2 + 1);
  const py = new Int32Array(px.length);
  let known = 0;
  let edge = 0;
  let point = 0;
  let rootX = 0;
  let rootY = 0;
  for (let node = 0; node < nodes; node++) {
    if (node === known) {
      // Not connected to what came before, at least not inside of this square.
      square.x[node] = rootX += signed();
      square.y[node] = rootY += signed();
      square.piece[node] = number();
      known++;
    }
    for (let open = number(); open > 0; open--) {
      const code = number();
      const target = code === 0 ? known++ : code & 1 ? node + (code >> 1) : node - (code >> 1);
      const kind = number();
      const between = number();
      let cx = (px[point] = square.x[node]);
      let cy = (py[point++] = square.y[node]);
      let metres = 0;
      for (let i = 0; i <= between; i++) {
        const [ax, ay] = [cx, cy];
        if (i < between || code === 0) {
          cx += signed();
          cy += signed();
        } else {
          cx = square.x[target];
          cy = square.y[target];
        }
        px[point] = cx;
        py[point++] = cy;
        metres += Math.hypot((cx - ax) * square.east, (cy - ay) * METRES);
      }
      if (code === 0) {
        square.x[target] = cx;
        square.y[target] = cy;
        square.piece[target] = square.piece[node];
      }
      square.from[edge] = node;
      square.to[edge] = target;
      square.kind[edge] = kind;
      square.metres[edge] = metres;
      square.first[node + 1]++;
      square.first[target + 1]++;
      square.shape[++edge] = point;
    }
  }
  square.climbs = at;
  square.hasClimbs = edges === 0 || at < data.length;
  for (let i = 0; i < edges && square.hasClimbs; i++) {
    square.up[i] = number();
    square.down[i] = number();
  }
  square.px = px.slice(0, point);
  square.py = py.slice(0, point);
  for (let i = 0; i < nodes; i++) square.first[i + 1] += square.first[i];
  const next = square.first.slice(0, nodes);
  for (let i = 0; i < edges; i++) {
    square.links[next[square.from[i]]++] = i;
    square.links[next[square.to[i]]++] = i;
  }
  return square;
}

/** The nearest spot on the way that a tap means. */
interface Spot {
  square: Square;
  edge: number;
  /** It lies between this point and the next one. */
  point: number;
  x: number;
  y: number;
  /** Metres to the tap. */
  far: number;
  /** How much of the edge lies before it, from 0 to 1. */
  part: number;
}

/** The nearest spot in each connected piece of the network. */
function snap(squares: Square[], [lng, lat]: LngLat, reach: number): Map<number, Spot> {
  const [tx, ty] = [lng * UNIT, lat * UNIT];
  const best = new Map<number, Spot>();
  for (const square of squares) {
    const { px, py, shape, east } = square;
    const [rx, ry] = [reach / east, reach / METRES];
    for (let edge = 0; edge < square.edges; edge++) {
      const piece = square.piece[square.from[edge]];
      let far = best.get(piece)?.far ?? reach;
      for (let i = shape[edge]; i < shape[edge + 1] - 1; i++) {
        // Most ways are nowhere near.
        if ((px[i] < tx - rx && px[i + 1] < tx - rx) || (px[i] > tx + rx && px[i + 1] > tx + rx)) continue;
        if ((py[i] < ty - ry && py[i + 1] < ty - ry) || (py[i] > ty + ry && py[i + 1] > ty + ry)) continue;
        const dx = (px[i + 1] - px[i]) * east;
        const dy = (py[i + 1] - py[i]) * METRES;
        const long = dx * dx + dy * dy;
        const part = long && Math.min(1, Math.max(0, ((tx - px[i]) * east * dx + (ty - py[i]) * METRES * dy) / long));
        const x = px[i] + (part * dx) / east;
        const y = py[i] + (part * dy) / METRES;
        const d = Math.hypot((tx - x) * east, (ty - y) * METRES);
        if (d >= far) continue;
        far = d;
        best.set(piece, { square, edge, point: i, x, y, far, part: 0 });
      }
    }
  }
  for (const spot of best.values()) {
    const { px, py, shape, east } = spot.square;
    let before = 0;
    let all = 0;
    for (let i = shape[spot.edge]; i < shape[spot.edge + 1] - 1; i++) {
      if (i === spot.point) before = all + Math.hypot((spot.x - px[i]) * east, (spot.y - py[i]) * METRES);
      all += Math.hypot((px[i + 1] - px[i]) * east, (py[i + 1] - py[i]) * METRES);
    }
    spot.part = all && Math.min(1, before / all);
  }
  return best;
}

/** How far a tap may be from a way, in metres. Tried one after the other. */
const REACH = [250, 1000, 5000];
/**
 * Where the search gives up: across a glacier there may only be a way around the whole mountain range. Looking for that takes long, and
 * nobody means it. The first is cost, about two to three for each metre on trails, and more on steep ones.
 */
const maxCost = (metres: number) => 80_000 + 15 * metres;
const maxSquares = (metres: number) => Math.min(250, 24 + metres / 700);
/**
 * How much the search aims at the goal. With 1 it finds the best way for sure, but looks in all directions. For 200 km that were 350 squares, 370 MB
 * of memory, and then no way. With 3 it is about 100 to 170 squares. On 11 pairs of points 40 to 80 km apart, the way cost at most 1.2 % more.
 */
const aim = (metres: number) => (metres < 80_000 ? Math.max(1, 1 + (metres - 20_000) / 30_000) : Math.min(4, 3 + (metres - 80_000) / 500_000));
const AHEAD = 4;
/** Milliseconds of work, after which the app may draw and react. */
const TURN = 24;

/** The squares around a spot. */
export function squaresAround([lng, lat]: LngLat, metres: number): [number, number][] {
  const north = metres / 111320;
  const east = north / Math.cos((lat * Math.PI) / 180);
  const all: [number, number][] = [];
  for (let x = Math.floor(worldX(lng - east) * SIZE); x <= Math.floor(worldX(lng + east) * SIZE); x++) {
    for (let y = Math.floor(worldY(lat + north) * SIZE); y <= Math.floor(worldY(lat - north) * SIZE); y++) all.push([x, y]);
  }
  return all;
}

/** The square, or null if there is none at this place. Throws if it cannot be loaded. */
export type LoadSquare = (x: number, y: number) => Promise<Square | null>;

/** What the search knows about the nodes of one square. */
interface Seen {
  square: Square;
  cost: Float64Array;
  /** The edge that leads here. Minus one at the start, minus two if it was in the square `other`. */
  edge: Int32Array;
  done: Uint8Array;
  other: Map<number, [Seen, number]>;
}

/** What has the lowest number comes out first. */
class Queue {
  private rank: number[] = [];
  private items: [Seen, number][] = [];
  get size() {
    return this.rank.length;
  }
  get lowest() {
    return this.rank[0];
  }
  add(rank: number, item: [Seen, number]) {
    let i = this.rank.length;
    for (let up; i > 0 && this.rank[(up = (i - 1) >> 2)] > rank; i = up) {
      this.rank[i] = this.rank[up];
      this.items[i] = this.items[up];
    }
    this.rank[i] = rank;
    this.items[i] = item;
  }
  take(): [Seen, number] {
    const result = this.items[0];
    const rank = this.rank.pop()!;
    const item = this.items.pop()!;
    const n = this.rank.length;
    if (n === 0) return result;
    let i = 0;
    for (;;) {
      let low = i * 4 + 1;
      if (low >= n) break;
      for (let k = low + 1, end = Math.min(low + 4, n); k < end; k++) if (this.rank[k] < this.rank[low]) low = k;
      if (this.rank[low] >= rank) break;
      this.rank[i] = this.rank[low];
      this.items[i] = this.items[low];
      i = low;
    }
    this.rank[i] = rank;
    this.items[i] = item;
    return result;
  }
}

/**
 * The best way along trails from one tapped point to another, as a line with its ground. It starts and ends on the trail, not at the tapped
 * points. Throws NoPathError if there is no such way, OutsideError if there are no squares, or whatever `load` throws.
 */
export async function findTrail(from: LngLat, to: LngLat, load: LoadSquare, sport: Sport = 'hike'): Promise<Pt[]> {
  /** Each one is only loaded once, also if `load` forgets it meanwhile. The number of them is what the search is allowed to use. */
  const loaded = new Map<string, Promise<Square | null>>();
  const fetch = (x: number, y: number) => {
    const key = `${x}/${y}`;
    let square = loaded.get(key);
    if (!square) {
      loaded.set(key, (square = load(x, y)));
      square.catch(() => loaded.delete(key));
    }
    return square;
  };
  const get = async (x: number, y: number) => {
    const square = await fetch(x, y);
    if (!square) throw new OutsideError('No trails here');
    return square;
  };
  const around = (p: LngLat, reach: number) => Promise.all(squaresAround(p, reach).map(([x, y]) => get(x, y)));

  let start: Spot | undefined;
  let end: Spot | undefined;
  for (const reach of REACH) {
    const [starts, ends] = (await Promise.all([around(from, reach), around(to, reach)])).map((squares, i) => snap(squares, i ? to : from, reach));
    // Both on the same piece of the network, because there is no way to an island.
    let far = Infinity;
    for (const [piece, a] of starts) {
      const b = ends.get(piece);
      if (!b || a.far + b.far >= far) continue;
      far = a.far + b.far;
      [start, end] = [a, b];
    }
    if (start) break;
  }
  if (!start || !end) throw new NoPathError('No trail near the points');
  const [first, last] = [start, end];

  const way = new Map<string, Way | null>();
  const pt = (x: number, y: number, tags: string): Pt => {
    if (!way.has(tags)) way.set(tags, readWay(tags));
    const w = way.get(tags);
    return { lng: x / UNIT, lat: y / UNIT, ele: null, ...(w && { way: w }) };
  };
  /** Adds a part of an edge without its first point. */
  const add = (line: Pt[], { px, py, kind, tags }: Square, edge: number, a: number, b: number) => {
    const step = a < b ? 1 : -1;
    for (let i = a; i !== b + step; i += step) go(line, pt(px[i], py[i], tags[kind[edge]]));
  };
  /** A tap right at a crossing is there twice, as the spot and as the end of a way. */
  const go = (line: Pt[], p: Pt) => {
    const now = line[line.length - 1];
    if (p.lng !== now.lng || p.lat !== now.lat) line.push(p);
  };
  const line: Pt[] = [{ lng: Math.round(first.x) / UNIT, lat: Math.round(first.y) / UNIT, ele: null }];
  const finish = () => {
    const p = pt(Math.round(last.x), Math.round(last.y), last.square.tags[last.square.kind[last.edge]]);
    // A line has two ends, even if both taps mean the same spot.
    if (line.length === 1) line.push(p);
    else go(line, p);
  };

  // Both on the same way. It may still be shorter around the other side, but only for a loop.
  const sameEdge = first.square === last.square && first.edge === last.edge;
  const between = last.part - first.part;
  const [atFirst, atLast] = [costsOf(first.square, sport), costsOf(last.square, sport)];
  const direct = !sameEdge ? Infinity : between > 0 ? between * atFirst.forth[first.edge] : -between * atFirst.back[first.edge];

  const seen = new Map<Square, Seen>();
  const about = (square: Square) => {
    let s = seen.get(square);
    if (!s) {
      s = {
        square,
        cost: new Float64Array(square.nodes).fill(Infinity),
        edge: new Int32Array(square.nodes),
        done: new Uint8Array(square.nodes),
        other: new Map(),
      };
      seen.set(square, s);
    }
    return s;
  };

  const queue = new Queue();
  // No way costs less than its length, so the straight line is the least that is left.
  const east = Math.cos((((from[1] + to[1]) / 2) * Math.PI) / 180) * METRES * 0.999;
  const left = (x: number, y: number) => Math.hypot((x - last.x) * east, (y - last.y) * METRES * 0.999);
  const straight = left(first.x, first.y);
  const strength = aim(straight);
  const reach = (s: Seen, node: number, cost: number, edge: number) => {
    if (cost >= s.cost[node]) return;
    s.cost[node] = cost;
    s.edge[node] = edge;
    queue.add(cost + strength * left(s.square.x[node], s.square.y[node]), [s, node]);
  };

  const ends: [number, number, number][] = [
    [last.square.x[last.square.from[last.edge]], last.square.y[last.square.from[last.edge]], last.part * atLast.forth[last.edge]],
    [last.square.x[last.square.to[last.edge]], last.square.y[last.square.to[last.edge]], (1 - last.part) * atLast.back[last.edge]],
  ];
  let best = direct;
  let arrived: { s: Seen; node: number; back: boolean } | null = null;
  const toFrom = first.part * atFirst.back[first.edge];
  reach(about(first.square), first.square.from[first.edge], toFrom, -1);
  reach(about(first.square), first.square.to[first.edge], (1 - first.part) * atFirst.forth[first.edge], -1);

  const [costLimit, squareLimit] = [maxCost(straight), maxSquares(straight)];
  /** Loads the next squares on the way to the goal meanwhile. One after the other, a long way would mostly wait. */
  const goal = [worldX(last.x / UNIT) * SIZE, worldY(last.y / UNIT) * SIZE];
  const prepare = (x: number, y: number) => {
    if (strength === 1) return;
    const [dx, dy] = [goal[0] - x - 0.5, goal[1] - y - 0.5];
    const far = Math.hypot(dx, dy);
    for (let i = 1; i <= Math.min(AHEAD, far); i++) {
      fetch(Math.floor(x + 0.5 + (dx * i) / far), Math.floor(y + 0.5 + (dy * i) / far)).catch(() => {});
    }
  };
  prepare(Math.floor(worldX(first.x / UNIT) * SIZE), Math.floor(worldY(first.y / UNIT) * SIZE));
  let outside = false;
  let turn = Date.now();
  for (let count = 0; queue.size > 0 && queue.lowest < best; count++) {
    if ((count & 255) === 0 && Date.now() - turn > TURN) {
      await new Promise((ok) => setTimeout(ok, 0));
      turn = Date.now();
    }
    if (queue.lowest > costLimit || loaded.size > squareLimit) throw new NoPathError('Only with a very long detour');
    const [s, node] = queue.take();
    if (s.done[node]) continue;
    s.done[node] = 1;
    const { square } = s;
    const [x, y, cost] = [square.x[node], square.y[node], s.cost[node]];

    for (let i = 0; i < 2; i++) {
      if (x !== ends[i][0] || y !== ends[i][1] || cost + ends[i][2] >= best) continue;
      best = cost + ends[i][2];
      arrived = { s, node, back: i === 1 };
    }

    const [w, south, e, north] = square.box;
    if (x < w || x >= e || y <= south || y > north) {
      // The next square knows all ways from here.
      const [nx, ny] = [Math.floor(worldX(x / UNIT) * SIZE), Math.floor(worldY(y / UNIT) * SIZE)];
      const ready = await fetch(nx, ny);
      if (!ready) {
        // On a long way, there is most likely another one that stays inside.
        if (strength === 1) throw new OutsideError('No trails there');
        outside = true;
        continue;
      }
      prepare(nx, ny);
      if (!ready.index) {
        ready.index = new Map();
        for (let i = 0; i < ready.nodes; i++) ready.index.set(keyOf(ready.x[i], ready.y[i]), i);
      }
      const there = ready.index.get(keyOf(x, y));
      const next = about(ready);
      if (there === undefined || next === s || next.done[there] || cost >= next.cost[there]) continue;
      next.other.set(there, [s, node]);
      reach(next, there, cost, -2);
      continue;
    }
    const { forth: there, back } = costsOf(square, sport);
    for (let l = square.first[node]; l < square.first[node + 1]; l++) {
      const edge = square.links[l];
      const forth = square.from[edge] === node;
      const target = forth ? square.to[edge] : square.from[edge];
      if (!s.done[target]) reach(s, target, cost + (forth ? there : back)[edge], edge);
    }
  }

  if (best === Infinity) throw outside ? new OutsideError('No way inside') : new NoPathError('No way between the points');
  if (best > costLimit) throw new NoPathError('Only with a very long detour');
  if (!arrived) {
    if (first.point < last.point) add(line, first.square, first.edge, first.point + 1, last.point);
    else if (first.point > last.point) add(line, first.square, first.edge, first.point, last.point + 1);
    finish();
    return line;
  }

  const steps: { square: Square; edge: number; back: boolean }[] = [];
  let { s, node } = arrived;
  while (s.edge[node] !== -1) {
    const edge = s.edge[node];
    if (edge === -2) {
      [s, node] = s.other.get(node)!;
      continue;
    }
    const back = s.square.to[edge] !== node;
    steps.push({ square: s.square, edge, back });
    node = back ? s.square.to[edge] : s.square.from[edge];
  }
  const { shape } = first.square;
  if (first.square.from[first.edge] === node && toFrom === s.cost[node]) add(line, first.square, first.edge, first.point, shape[first.edge]);
  else add(line, first.square, first.edge, first.point + 1, shape[first.edge + 1] - 1);
  for (const { square, edge, back } of steps.reverse()) {
    const [a, b] = [square.shape[edge], square.shape[edge + 1] - 1];
    if (back) add(line, square, edge, b - 1, a);
    else add(line, square, edge, a + 1, b);
  }
  const l = last.square.shape;
  if (arrived.back && last.point < l[last.edge + 1] - 2) add(line, last.square, last.edge, l[last.edge + 1] - 2, last.point + 1);
  else if (!arrived.back && last.point > l[last.edge]) add(line, last.square, last.edge, l[last.edge] + 1, last.point);
  finish();
  return line;
}
