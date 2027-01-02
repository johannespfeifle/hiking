import { breather } from './breather';
import type { TrackPoint } from './types';

// GPS is off to the same side for minutes, and nothing in it shows that. But whoever takes the same way back measures it a second time, and by then GPS is
// off in another way. So the middle of both lines is closer to the real way than each of them, and a way that was walked twice is one line on the map.

/** So much of the error that the phone tells is left after lib/clean.ts, and never less than this, in metres. The same as in lib/onWays.ts. */
const LEFT = 0.5;
const BEST = 2;
/** Two lines of the same way point about so far beside each other, in degrees. */
const BESIDE = 20;
/**
 * And the barometer says the same height there, give or take so many metres, and so many more for each hour in between, because of the weather. In a
 * forest, GPS cannot tell the legs of a zigzag path apart, but each of them is higher than the one before.
 */
const HIGHER = 2;
const WEATHER = 6;
/** Lines further away are never looked at, in metres. Where GPS had a gap of more than this, the line is only a guess. */
const REACH = 25;
/** So many metres further along the track, someone is there again: in the same direction after a round, or on the way back. */
const ROUND = 50;
const TURNED = 10;
/**
 * How sure it is that two lines are the same way, added up along them. Each so many metres count as one, because GPS is off to the same side for a while.
 * Each one adds `SAME`, less the more the lines are apart: half the square of how many times further that is than usual.
 */
const EACH = 20;
const SAME = 2;
/** With this sum they are the same, which takes about 100 m. The legs of hairpins stay below it, because they soon lead apart. */
const SURE = 8;
/** So much of the sum may get lost in between, while GPS is further off than it says. With more, the ways are different ones for a while. */
const LOST = 12;
/** Both lines go on by the same metres, give or take these. */
const SLIP = 8;
/** If nothing fits for so many metres, the other line has gone somewhere else. */
const GONE = 30;
/** Lines come together and part again over so many metres, except at the start and the end of a hike, where there is nothing to lead on to. */
const TAPER = 20;
/** The points so many metres before and after one move by about as much. With less, the bends of both lines blur, and the way gets shorter. */
const SOFT = 8;

type Pair = [east: number, north: number];
/** The place where someone passed by a point at another time. */
interface Spot {
  /** The point, and the one that comes after this place on the other line. */
  i: number;
  next: number;
  /** Metres from the start of the track to this place. */
  at: number;
  /** Whether they went in the same direction there, and whether that was later. Along one line, neither changes. */
  forth: boolean;
  later: boolean;
  /** How far the point has to move to be there. */
  shift: Pair;
  /** How unlikely it is that both are the same way, as a negative logarithm. */
  cost: number;
}

const far = ([a, b]: Pair, [c, d]: Pair) => Math.hypot(c - a, d - b);
/** The direction over some metres around each point. */
const directions = (line: Pair[]) =>
  line.map((p, i) => {
    let [a, b] = [i, i];
    while (a > 0 && far(line[a], p) < 8) a--;
    while (b < line.length - 1 && far(line[b], p) < 8) b++;
    return Math.atan2(line[b][1] - line[a][1], line[b][0] - line[a][0]);
  });

/** The parts of two lines that are the same way for sure. `at`: metres from the start of the track to each point. */
function sureParts(spots: Spot[], at: number[]): Spot[][] {
  const parts: Spot[][] = [];
  let [sum, most, first, last] = [0, 0, 0, 0];
  const close = () => {
    if (most >= SURE) parts.push(spots.slice(first, last + 1));
    sum = most = 0;
  };
  spots.forEach((spot, n) => {
    if (n === 0) return;
    if (sum <= 0) {
      close();
      first = n - 1;
    }
    sum += Math.min(1, (at[spot.i] - at[spots[n - 1].i]) / EACH) * (SAME - spot.cost);
    if (sum > most) [most, last] = [sum, n];
    else if (sum < most - LOST) close();
  });
  close();
  return parts;
}

/**
 * Brings the lines of a way that was walked more than once together, in their middle. The more exact GPS was, the more a line counts. Ways that only run
 * beside each other stay apart if GPS can tell them apart, which it cannot for a few metres.
 */
export async function sameWay<P extends Pick<TrackPoint, 'lat' | 'lng' | 'accuracy' | 'segment' | 't' | 'baro'>>(track: P[]): Promise<P[]> {
  if (track.length < 3) return track;
  const rest = breather();
  const [from] = track;
  const toNorth = 111_195;
  const toEast = toNorth * Math.cos((from.lat * Math.PI) / 180);
  const line = track.map((p): Pair => [(p.lng - from.lng) * toEast, (p.lat - from.lat) * toNorth]);
  const exact = track.map(({ accuracy }) => Math.max(BEST, LEFT * (accuracy ?? 10)));
  const direction = directions(line);
  const at = [0];
  for (let i = 1; i < line.length; i++) at[i] = at[i - 1] + far(line[i - 1], line[i]);

  /** The pieces of the line by where they are. Each one has the number of the point at its end. */
  const cells = new Map<string, number[]>();
  const cell = (x: number, y: number) => `${Math.floor(x / REACH)} ${Math.floor(y / REACH)}`;
  for (let k = 1; k < line.length; k++) {
    if (track[k].segment !== track[k - 1].segment || at[k] - at[k - 1] > REACH) continue;
    for (const key of new Set([cell(...line[k - 1]), cell(...line[k])])) {
      const known = cells.get(key);
      if (known) known.push(k);
      else cells.set(key, [k]);
    }
  }

  /** The closest place of each other time that someone passed by. */
  const spotsAt = (i: number): Spot[] => {
    const [x, y] = line[i];
    const near = new Set<number>();
    for (const g of [-REACH, 0, REACH]) for (const h of [-REACH, 0, REACH]) for (const k of cells.get(cell(x + g, y + h)) ?? []) near.add(k);
    const spots: Spot[] = [];
    let before = 0;
    let pass: Spot[] = [];
    for (const k of [...near].sort((a, b) => a - b)) {
      if (k > before + 1) pass = [];
      before = k;
      const [[ax, ay], [bx, by]] = [line[k - 1], line[k]];
      const [dx, dy] = [bx - ax, by - ay];
      const long = at[k] - at[k - 1];
      const part = long && Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long ** 2));
      const shift: Pair = [ax + part * dx - x, ay + part * dy - y];
      const apart = Math.hypot(...shift);
      if (apart > REACH) continue;
      const there = at[k - 1] + part * long;
      const turned = Math.cos(direction[i] - direction[k]);
      const forth = turned > 0;
      if (Math.abs(at[i] - there) < (forth ? ROUND : TURNED)) continue;
      const beside = (Math.acos(Math.min(1, Math.abs(turned))) * 180) / Math.PI;
      const higher = Math.abs((track[i].baro ?? NaN) - (track[k].baro ?? NaN)) || 0;
      const hours = Math.abs(track[i].t - track[k].t) / 3_600_000;
      const times = apart ** 2 / (exact[i] ** 2 + exact[k] ** 2);
      const cost = (times + (beside / BESIDE) ** 2 + Math.max(0, higher / (HIGHER + WEATHER * hours) - 1) ** 2) / 2;
      const spot: Spot = { i, next: k, at: there, forth, later: there > at[i], shift, cost };
      const same = pass.find((s) => s.forth === forth && s.later === spot.later);
      if (!same) {
        pass.push(spot);
        spots.push(spot);
      } else if (cost < same.cost) Object.assign(same, spot);
    }
    return spots;
  };

  // Places that follow each other on the other line too.
  const lines: Spot[][] = [];
  let open: Spot[][] = [];
  for (let i = 0; i < line.length; i++) {
    const spots = new Set(spotsAt(i));
    for (const other of open) {
      const last = other.at(-1)!;
      const metres = at[i] - at[last.i];
      const expected = last.at + (last.forth ? metres : -metres);
      let best: Spot | null = null;
      for (const spot of spots) {
        if (spot.forth !== last.forth || spot.later !== last.later) continue;
        if (Math.abs(spot.at - expected) < (best ? Math.abs(best.at - expected) : SLIP + metres / 2)) best = spot;
      }
      if (!best) continue;
      other.push(best);
      spots.delete(best);
    }
    const started = [...spots].map((spot) => [spot]);
    lines.push(...started);
    open = [...open, ...started].filter((other) => at[i] - at[other.at(-1)!.i] <= GONE);
    await rest();
  }

  const shifts = line.map((): Pair => [0, 0]);
  const weights = exact.map((e) => 1 / e ** 2);
  for (const part of lines.flatMap((other) => sureParts(other, at))) {
    const [first, last] = [part[0].i, part.at(-1)!.i];
    const start = first === 0 ? -Infinity : at[first];
    const end = last === line.length - 1 ? Infinity : at[last];
    for (const { i, next, shift } of part) {
      const t = Math.min(1, (at[i] - start) / TAPER, (end - at[i]) / TAPER);
      const counts = t * t * (3 - 2 * t);
      const weight = counts / exact[next] ** 2;
      shifts[i][0] += weight * shift[0];
      shifts[i][1] += weight * shift[1];
      weights[i] += weight;
    }
  }
  return track.map((p, i) => {
    let [x, y, sum] = [0, 0, 0];
    const add = (k: number, counts: number) => {
      x += (counts * shifts[k][0]) / weights[k];
      y += (counts * shifts[k][1]) / weights[k];
      sum += counts;
    };
    add(i, 1);
    for (const by of [-1, 1]) {
      for (let k = i + by; k >= 0 && k < line.length; k += by) {
        const counts = Math.exp(-(((at[k] - at[i]) / SOFT) ** 2) / 2);
        if (counts < 0.05) break;
        add(k, counts);
      }
    }
    return { ...p, lat: p.lat + y / sum / toNorth, lng: p.lng + x / sum / toEast };
  });
}
