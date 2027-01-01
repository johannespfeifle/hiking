import { deflateSync } from 'fflate';
import { expect, test } from 'vitest';
import { NoPathError } from '../src/lib/brouter';
import { squareBox, worldX, worldY } from '../src/lib/tiles';
import { costsOf, findTrail, OutsideError, readSquare, squaresAround, TRAIL_ZOOM, type Square } from '../src/lib/trails';
import type { LngLat } from '../src/lib/types';

/** A way from one crossing to another: names of the crossings, kind, and spots in between. */
type Edge = [from: string, to: string, kind: number, between?: LngLat[]];
const KINDS: [cost: number, tags: string][] = [[1, 'highway=path'], [5, 'highway=secondary surface=asphalt']];

/** Writes a square like scripts/trails/TrailTiles.java does. */
function pack(nodes: Record<string, LngLat>, edges: Edge[], piece: Record<string, number> = {}, climbs: [up: number, down: number][] = [], kinds = KINDS, back?: number[]): Uint8Array {
  const out: number[] = [];
  const number = (v: number) => {
    for (; v > 127; v >>>= 7) out.push((v & 127) | 128);
    out.push(v);
  };
  const signed = (v: number) => number(v < 0 ? -v * 2 - 1 : v * 2);
  const unit = ([lng, lat]: LngLat) => [Math.round(lng * 1e5), Math.round(lat * 1e5)];
  number(back ? 2 : 1);
  number(kinds.length);
  for (const [i, [cost, tags]] of kinds.entries()) {
    number(cost * 100);
    if (back) number(back[i] * 100);
    number(tags.length);
    for (const c of tags) out.push(c.charCodeAt(0));
  }
  const names = Object.keys(nodes);
  number(names.length);
  number(edges.length);
  const order: string[] = [];
  const written = new Set<Edge>();
  let root = [0, 0];
  for (let i = 0; i < names.length; i++) {
    if (i === order.length) {
      const name = names.find((n) => !order.includes(n))!;
      order.push(name);
      const [x, y] = unit(nodes[name]);
      signed(x - root[0]);
      signed(y - root[1]);
      root = [x, y];
      number(piece[name] ?? 0);
    }
    const name = order[i];
    const open = edges.filter((e) => !written.has(e) && (e[0] === name || e[1] === name));
    number(open.length);
    for (const e of open) {
      written.add(e);
      const back = e[0] !== name;
      const other = back ? e[0] : e[1];
      const known = order.indexOf(other);
      if (known < 0) order.push(other);
      number(known < 0 ? 0 : known > i ? (known - i) * 2 + 1 : (i - known) * 2);
      const between = back ? [...(e[3] ?? [])].reverse() : (e[3] ?? []);
      number(e[2]);
      number(between.length);
      let [x, y] = unit(nodes[name]);
      for (const p of known < 0 ? [...between, nodes[other]] : between) {
        const [px, py] = unit(p);
        signed(px - x);
        signed(py - y);
        [x, y] = [px, py];
      }
    }
  }
  // In the order in which the edges were written, like scripts/trails/climbs.mjs.
  if (climbs.length > 0) for (const e of written) for (const m of climbs[edges.indexOf(e)]) number(m);
  return deflateSync(Uint8Array.from(out));
}

const X = Math.floor(worldX(8) * 2 ** TRAIL_ZOOM);
const Y = Math.floor(worldY(46.6) * 2 ** TRAIL_ZOOM);
const [west, south, east, north] = squareBox(`${X}/${Y}`, TRAIL_ZOOM);
const mid: LngLat = [(west + east) / 2, (south + north) / 2];
/** So many hundredths of a degree from the middle of the square. */
const at = (x: number, y: number): LngLat => [mid[0] + x / 100, mid[1] + y / 100];
const empty = pack({}, []);
const load = (squares: Record<string, Uint8Array>, missing: string[] = []) => {
  const read = new Map<string, Square>();
  return async (x: number, y: number) => {
    const key = `${x - X}/${y - Y}`;
    if (missing.includes(key)) return null;
    if (!read.has(key)) read.set(key, readSquare(squares[key] ?? empty, x, y));
    return read.get(key)!;
  };
};
const short = (p: { lng: number; lat: number }) => [Math.round((p.lng - mid[0]) * 1000) / 10, Math.round((p.lat - mid[1]) * 1000) / 10];

// A straight road from a to b, and a path that makes a bend. c is a dead end.
const nodes = { a: at(-2, 0), b: at(2, 0), c: at(-2, 1) };
const edges: Edge[] = [['a', 'b', 1], ['a', 'b', 0, [at(0, 1)]], ['c', 'a', 0]];

test('reads a square', () => {
  const s = readSquare(pack(nodes, edges), X, Y);
  expect([s.nodes, s.edges, s.tags, s.factors]).toEqual([3, 3, KINDS.map((k) => k[1]), [1, 5]]);
  // About 3.06 km, five times as unpleasant.
  const { forth, back } = costsOf(s, 'hike');
  expect(forth[0] / 5).toBeGreaterThan(3000);
  expect(forth[0] / 5).toBeLessThan(3100);
  expect(back).toEqual(forth);
  expect(Array.from(s.first)).toEqual([0, 3, 5, 6]);
});

test('takes the longer path instead of the road, in both directions, and knows its ground', async () => {
  const net = load({ '0/0': pack(nodes, edges) });
  const line = await findTrail(at(-2, 1), at(2, 0), net);
  expect(line.map(short)).toEqual([[-2, 1], [-2, 0], [0, 1], [2, 0]]);
  expect(line[1].way).toMatchObject({ type: 'trail', ground: 'path' });
  expect((await findTrail(at(2, 0), at(-2, 1), net)).map(short)).toEqual([[2, 0], [0, 1], [-2, 0], [-2, 1]]);
});

test('starts and ends on the trail next to a tap, also in the middle of it', async () => {
  const net = load({ '0/0': pack(nodes, edges) });
  // 0.1 is about 110 m to the north.
  const line = (await findTrail(at(-2.05, 0.5), at(-1, 0.6), net)).map(short);
  expect(line[0]).toEqual([-2, 0.5]);
  expect(line[1]).toEqual([-2, 0]);
  expect(line).toHaveLength(3);
  // It arrives from the other end, and does not run past the spot.
  const part = (await findTrail(at(-2, 1), at(1, 0.55), net)).map(short);
  expect(part.slice(0, 3)).toEqual([[-2, 1], [-2, 0], [0, 1]]);
  expect(part).toHaveLength(4);
  expect((await findTrail(at(2, 0), at(-2, 0.5), net)).map(short)).toEqual([[2, 0], [0, 1], [-2, 0], [-2, 0.5]]);
  // Both on the same way.
  expect((await findTrail(at(-2, 0.8), at(-2, 0.2), net)).map(short)).toEqual([[-2, 0.8], [-2, 0.2]]);
  expect((await findTrail(at(1, 0.55), at(-1, 0.55), net)).map((p) => short(p)[0]).map(Math.sign)).toEqual([1, 0, -1]);
});

test('goes on in the next square', async () => {
  const far: LngLat = [east + 0.02, mid[1]];
  const over: Edge = ['b', 'd', 0];
  const net = load({
    '0/0': pack({ ...nodes, d: far }, [...edges, over]),
    '1/0': pack({ b: nodes.b, d: far, e: [east + 0.04, mid[1]] }, [over, ['d', 'e', 0]]),
  });
  const line = await findTrail(at(-2, 1), [east + 0.04, mid[1]], net);
  expect(line).toHaveLength(6);
  expect(line[5].lng).toBeCloseTo(east + 0.04, 4);
  expect(await findTrail([east + 0.04, mid[1]], at(-2, 1), net)).toHaveLength(6);
});

test('ignores a way that is connected to nothing else', async () => {
  const island = { ...nodes, i: at(-2.01, 0.9), j: at(-2.01, 1.1) };
  const net = load({ '0/0': pack(island, [...edges, ['i', 'j', 0]], { i: 1 }) });
  expect((await findTrail(at(-2.01, 1), at(2, 0), net)).map(short)[0]).toEqual([-2, 1]);
});

test('says when there is no way, and when it does not know', async () => {
  await expect(findTrail(at(0, 0), at(1, 0), load({}))).rejects.toThrow(NoPathError);
  const apart = pack({ a: at(-6, 0), b: at(-5, 0), c: at(5, 0), d: at(6, 0) }, [['a', 'b', 0], ['c', 'd', 0]], { c: 1 });
  await expect(findTrail(at(-6, 0), at(6, 0), load({ '0/0': apart }))).rejects.toThrow(NoPathError);
  await expect(findTrail(at(-2, 0), at(2, 0), load({}, ['0/0']))).rejects.toThrow(OutsideError);
});

test('gives up on a way around a whole mountain range', async () => {
  const long: Edge[] = [['a', 'b', 1, Array.from({ length: 60 }, (_, i) => at(i % 2 ? 2 : -2, 3 - i / 20))]];
  const net = load({ '0/0': pack({ a: at(-0.1, 0), b: at(0.1, 0) }, long) });
  await expect(findTrail(at(-0.1, 0), at(0.1, 0), net)).rejects.toThrow('detour');
});

test('knows which squares lie around a spot', () => {
  expect(squaresAround(mid, 100)).toEqual([[X, Y]]);
  expect(squaresAround([east, north], 100)).toHaveLength(4);
});

/** A net as wide as the world: the middle of each square is a crossing, with roads to those of its four neighbours. */
function wideNet(missing: (x: number, y: number) => boolean = () => false) {
  const middle = (x: number, y: number): LngLat => {
    const [w, s, e, n] = squareBox(`${X + x}/${Y + y}`, TRAIL_ZOOM);
    return [(w + e) / 2, (s + n) / 2];
  };
  const asked: string[] = [];
  let open = 0;
  let most = 0;
  return {
    middle, asked, most: () => most,
    async load(tx: number, ty: number) {
      const [x, y] = [tx - X, ty - Y];
      asked.push(`${x}/${y}`);
      most = Math.max(most, ++open);
      await new Promise((ok) => setTimeout(ok, 1));
      open--;
      if (missing(x, y)) return null;
      const around = { m: middle(x, y), e: middle(x + 1, y), w: middle(x - 1, y), n: middle(x, y - 1), s: middle(x, y + 1) };
      return readSquare(pack(around, [['m', 'e', 1], ['w', 'm', 1], ['m', 'n', 1], ['s', 'm', 1]]), tx, ty);
    },
  };
}

test('a very long way aims at the goal, and loads what comes next meanwhile', async () => {
  const net = wideNet();
  const line = await findTrail(net.middle(0, 0), net.middle(16, 0), net.load); // 215 km
  expect(line).toHaveLength(17);
  expect(new Set(net.asked).size).toBe(net.asked.length); // Each square only once.
  // Looking in all directions, it would need more than it may use. These roads are worse than most real ways, so real ones need fewer.
  expect(net.asked.length).toBeLessThan(200);
  expect(net.most()).toBeGreaterThan(3);
});

test('a long way goes around a place without trails, a short one asks somebody else', async () => {
  const hole = wideNet((x, y) => x === 4 && y === 0);
  const line = await findTrail(hole.middle(0, 0), hole.middle(8, 0), hole.load);
  expect(line).toHaveLength(11);
  await expect(findTrail(hole.middle(3, 0), hole.middle(4, 1), hole.load)).rejects.toThrow(OutsideError);
  const wall = wideNet((x) => x === 4);
  await expect(findTrail(wall.middle(0, 0), wall.middle(8, 0), wall.load)).rejects.toThrow(/inside|detour/);
});

test('goes around a mountain, but not for a small hill, and knows up from down', async () => {
  // Both are paths: straight over the top with 3 km, or a bend with about 4.2 km.
  const both: Edge[] = [['a', 'b', 0], ['a', 'b', 0, [at(0, 1.3)]]];
  const ends = { a: at(-2, 0), b: at(2, 0) };
  const way = async (climbs: [number, number][], from = ends.a, to = ends.b) =>
    (await findTrail(from, to, load({ '0/0': pack(ends, both, {}, climbs) }))).length === 2 ? 'over' : 'around';
  expect(await way([[0, 0], [0, 0]])).toBe('over');
  expect(await way([[20, 20], [0, 0]])).toBe('over');
  expect(await way([[300, 300], [0, 0]])).toBe('around');
  // 100 m up are worth a detour of 1300 m, and 100 m down one of 400 m.
  expect(await way([[100, 0], [0, 0]])).toBe('around');
  expect(await way([[100, 0], [0, 0]], ends.b, ends.a)).toBe('over');
});

test('a spot in the middle of a way only has its part of the climb', async () => {
  const s = readSquare(pack(nodes, edges, {}, [[100, 0], [0, 30], [7, 200]]), X, Y);
  expect(s.hasClimbs).toBe(true);
  expect(readSquare(pack(nodes, edges), X, Y).hasClimbs).toBe(false);
  const { forth, back } = costsOf(s, 'hike');
  expect(forth[0] - back[0]).toBeCloseTo(100 * (13 - 4), 6);
  expect(back[1] - forth[1]).toBeCloseTo(30 * (13 - 4), 6);
  const net = load({ '0/0': pack(nodes, edges, {}, [[0, 0], [100, 0], [0, 0]]) });
  expect((await findTrail(at(1, 0.55), at(-1, 0.55), net)).map(short)).toHaveLength(3);
  expect((await findTrail(at(-1, 0.55), at(2, 0), net)).map(short)).toEqual([[-1, 0.5], [0, 1], [2, 0]]);
});

test('a run goes another way than a hike: no hard ground, no stony trail, and not straight up', async () => {
  const kinds: [cost: number, tags: string][] = [[1.5, 'highway=path'], [2, 'highway=track surface=gravel'], [1.6, 'highway=path sac_scale=demanding_mountain_hiking'], [1.9, 'highway=service surface=asphalt']];
  const nodes = { a: at(-1, 0), b: at(1, 0), n: at(0, 0.3) };
  /** Whether a run and a hike go straight, or over the other way, which is a bit longer. */
  const ways = async (straight: number, around: number, climbs: [number, number][] = []) => {
    const net = load({ '0/0': pack(nodes, [['a', 'b', straight], ['a', 'n', around], ['n', 'b', around]], {}, climbs, kinds) });
    const points = await Promise.all((['hike', 'run'] as const).map((sport) => findTrail(at(-1, 0), at(1, 0), net, sport)));
    return points.map((l) => (l.length === 2 ? 'straight' : 'around'));
  };
  expect(await ways(0, 1)).toEqual(['straight', 'straight']);
  expect(await ways(3, 1)).toEqual(['straight', 'around']);
  expect(await ways(2, 0)).toEqual(['straight', 'around']);
  expect(await ways(0, 1, [[40, 40], [0, 0], [0, 0]])).toEqual(['straight', 'around']);
});

test('a bike does not go the wrong way through a one-way street', async () => {
  const nodes = { a: at(-1, 0), b: at(1, 0), n: at(0, 0.3) };
  const net = load({ '0/0': pack(nodes, [['a', 'b', 0], ['a', 'n', 1], ['n', 'b', 1]], {}, [], [[1, 'highway=residential oneway=yes'], [1.2, 'highway=track']], [5, 1.2]) });
  expect(await findTrail(at(-1, 0), at(1, 0), net, 'ride')).toHaveLength(2);
  expect(await findTrail(at(1, 0), at(-1, 0), net, 'ride')).toHaveLength(3);
});
