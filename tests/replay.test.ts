import { afterEach, expect, test, vi } from 'vitest';
import type { Fix } from '../src/lib/geo';
import type { Sport } from '../src/lib/types';

/**
 * Whole recordings on an imitated iPhone, compared with the way that was really walked. It does what the recorder in `modules/background-session` does:
 * every position until an exact one, then one after some metres, and handed over together while the screen is off.
 */
const phone = vi.hoisted(() => {
  const listeners: ((state: string) => void)[] = [];
  const app = { currentState: 'active', addEventListener: (_: string, l: (state: string) => void) => void listeners.push(l) };
  return {
    app, level: 0.8, metres: 0, collect: 0, waiting: [] as Fix[], tell: async () => {}, steps: async (_from: number, _to: number): Promise<number | null> => null,
    goes: (state: string) => {
      app.currentState = state;
      listeners.forEach((l) => l(state));
    },
  };
});
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: phone.app }));
vi.mock('expo-battery', () => ({
  getBatteryLevelAsync: async () => phone.level,
  getPowerStateAsync: async () => ({ batteryLevel: phone.level, batteryState: 1, lowPowerMode: phone.level <= 0.2 }),
  BatteryState: { UNPLUGGED: 1, CHARGING: 2, FULL: 3 },
}));
vi.mock('expo-location', () => ({ hasServicesEnabledAsync: async () => true, requestForegroundPermissionsAsync: async () => ({ granted: true }) }));
vi.mock('../src/services/gps', () => ({
  startGps: async (metres: number, collect: number) => void Object.assign(phone, { metres, collect }),
  stopGps: async () => {},
  isGpsOn: async () => true,
  onFixes: (tell: () => Promise<void>) => void (phone.tell = tell),
  takeFixes: async () => phone.waiting.splice(0),
  countSteps: (from: number, to: number) => phone.steps(from, to),
  isLocked: async () => true,
  usage: async () => null,
}));
vi.mock('../src/services/mapStyles', () => ({ OVERLAYS: { trails: {} }, overlaySetting: (key: string) => key, toBasemap: () => 'hiking' }));
vi.mock('../src/services/navigation', () => ({ getNavigation: () => null, setNavigation: () => {}, followFixes: () => {} }));
vi.mock('../src/data', async () => ({ store: (await import('./helpers')).testStore() }));

const { store } = await import('../src/data');
const { finishHike, startHike } = await import('../src/services/recording');

const M = 111195;
const EAST = M * Math.cos((47 * Math.PI) / 180);
type Spot = [x: number, y: number];

/** The same numbers in every run of the test. */
function dice(seed: number) {
  const even = () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);
  return { even, normal: () => Math.sqrt(-2 * Math.log(even() || 1e-9)) * Math.cos(2 * Math.PI * even()) };
}

/** A way with a bend about every 60 m, some of them hairpins. */
function wayOf(length: number, { even }: ReturnType<typeof dice>): Spot[] {
  const way: Spot[] = [[0, 0]];
  let [angle, turn, left] = [0, 0, 0];
  for (let m = 0; m < length; m++) {
    if (left-- <= 0) [turn, left] = even() < 0.5 ? [0, 20 + even() * 60] : [(even() - 0.5) * 0.3, 8 + even() * 14];
    angle += turn;
    const [x, y] = way[m];
    way.push([x + Math.cos(angle), y + Math.sin(angle)]);
  }
  return way;
}

interface Trip {
  sport: Sport;
  minutes: number;
  /** Metres per second at a time. */
  speed: (second: number) => number;
  /** How exact GPS says it is then, in metres. Null without any. */
  gps?: (second: number) => number | null;
  /** So many times further off it really is. */
  lies?: (second: number) => number;
  /** The app is open then. */
  looks?: (second: number) => boolean;
  /** The phone does not say the speed and the direction then, although GPS is there. */
  silent?: (second: number) => boolean;
  /** What the step counter counts in a second. Null without one. By itself, it counts right. */
  steps?: (second: number, speed: number) => number | null;
  level?: number;
  seed?: number;
}

async function record({ sport, minutes, speed, gps = () => 4, lies = () => 1, looks = () => false, silent = () => false, steps = (_, v) => Math.min(2.7, v * 1.6), level = 0.8, seed = 7 }: Trip) {
  // From a full second on, like GPS.
  vi.useFakeTimers({ now: Math.ceil(Date.now() / 1000) * 1000 });
  await vi.advanceTimersByTimeAsync(24 * 3_600_000);
  const chance = dice(seed);
  const way = wayOf(minutes * 60 * 8, chance);
  phone.level = level;
  const begin = Date.now();
  const counted: (number | null)[] = [];
  phone.steps = async (from, to) => {
    const part = counted.slice(Math.max(0, Math.round((from - begin) / 1000)), Math.max(0, Math.round((to - begin) / 1000)));
    return part.includes(null) ? null : Math.floor(part.reduce<number>((sum, n) => sum + n!, 0));
  };
  let at = 0;
  let error: Spot = [0, 0];
  let last: Spot | null = null;
  let taken = begin;
  const spot = (metres: number): Spot => {
    const i = Math.max(0, Math.min(way.length - 2, Math.floor(metres)));
    return [0, 1].map((k) => way[i][k] + (way[i + 1][k] - way[i][k]) * (metres - i)) as Spot;
  };
  const truth = () => spot(at);
  const walked = new Map<number, Spot>();
  const metres = new Map<number, number>();
  /** `moved`: how many metres to the east and to the north in the last second, as GPS measures it. Null if it does not know. */
  const fix = ([x, y]: Spot, accuracy: number, moved: Spot | null, inexact = 0, late = 0): Fix => {
    const speed = moved ? Math.hypot(...moved) : -1;
    const knows = moved && speed > 0.3;
    return {
      t: Date.now() + late, lat: 47 + y / M, lng: 9 + x / EAST, accuracy, ele: 500, baro: null, speed, speedAccuracy: moved ? inexact : -1,
      course: knows ? ((Math.atan2(...moved) * 180) / Math.PI + 360) % 360 : -1, courseAccuracy: knows ? (Math.atan2(inexact, speed) * 180) / Math.PI : -1,
    };
  };
  await startHike(sport);
  for (let second = 0; second < minutes * 60; second++) {
    const open = second < 10 || looks(second);
    if (open !== (phone.app.currentState === 'active')) phone.goes(open ? 'active' : 'background');
    await vi.advanceTimersByTimeAsync(1000);
    const v = speed(second);
    const [beforeX, beforeY] = truth();
    at += v;
    counted.push(steps(second, v));
    const exact = gps(second);
    // The error of GPS changes slowly, over about 20 seconds.
    const size = (exact ?? 5) * 0.6 * lies(second);
    error = error.map((e) => e * 0.95 + size * 0.31 * chance.normal()) as Spot;
    const [x, y] = truth();
    walked.set(Date.now(), [x, y]);
    metres.set(Date.now(), at);
    // The worse the signal, the worse are speed and direction. Under a roof, the phone often does not know them.
    const rough = (exact ?? 0) * lies(second) > 10;
    const isQuiet = silent(second) || (rough && v === 0 && chance.even() < 0.3);
    const inexact = rough ? 0.35 : 0.12;
    let next = fix([x + error[0], y + error[1]], exact ?? 0, isQuiet ? null : [x - beforeX + inexact * chance.normal(), y - beforeY + inexact * chance.normal()], inexact);
    if (exact === null || chance.even() < 0.03) {
      // From Wi-Fi: far off, and it does not always say so.
      next = fix([x + 40 * chance.normal(), y + 40 * chance.normal()], [8, 18, 35, 65][Math.floor(chance.even() * 4)], null, 0, 10 + Math.floor(chance.even() * 980));
    }
    const here: Spot = [(next.lng - 9) * EAST, (next.lat - 47) * M];
    if (last && Math.hypot(here[0] - last[0], here[1] - last[1]) < phone.metres) continue;
    if (next.accuracy! <= 10 || last) last = here;
    phone.waiting.push(next);
    if (!open && Date.now() - taken < phone.collect) continue;
    taken = Date.now();
    await phone.tell();
  }
  phone.goes('active');
  await vi.advanceTimersByTimeAsync(1000);
  const { id } = store.activeHike()!;
  await Promise.all([finishHike(id), vi.advanceTimersByTimeAsync(5000)]);

  const points = store.hikePoints(id).map((p) => ({ ...p, x: (p.lng - 9) * EAST, y: (p.lat - 47) * M }));
  const real = way.slice(0, Math.round(at) + 1);
  const off = points.map((p) => Math.min(...real.map(([x, y]) => Math.hypot(x - p.x, y - p.y)))).sort((a, b) => a - b);
  const legs = points.slice(1).map((p, i) => ({ m: Math.hypot(p.x - points[i].x, p.y - points[i].y), s: (p.t - points[i].t) / 1000 }));
  // How many degrees each piece of the line points beside the way that was walked in that time.
  const tilts = points.slice(1).flatMap((p, i) => {
    const [from, to] = [walked.get(points[i].t), walked.get(p.t)];
    if (!from || !to || Math.hypot(to[0] - from[0], to[1] - from[1]) < 2) return [];
    const wrong = Math.atan2(p.y - points[i].y, p.x - points[i].x) - Math.atan2(to[1] - from[1], to[0] - from[0]);
    return [(Math.abs(Math.atan2(Math.sin(wrong), Math.cos(wrong))) * 180) / Math.PI];
  }).sort((a, b) => a - b);
  // How far the line goes back where the way goes on. That is what a hook at a traffic light looks like.
  const back = points.slice(1).reduce((sum, p, i) => {
    const m = ((metres.get(points[i].t) ?? NaN) + (metres.get(p.t) ?? NaN)) / 2;
    if (Number.isNaN(m)) return sum;
    const [[a, b], [c, d]] = [spot(m - 3), spot(m + 3)];
    return sum + Math.max(0, -((p.x - points[i].x) * (c - a) + (p.y - points[i].y) * (d - b)) / Math.hypot(c - a, d - b));
  }, 0);
  return {
    count: points.length,
    median: off[off.length >> 1],
    most: off[Math.floor(off.length * 0.9)],
    worst: off.at(-1)!,
    step: Math.max(...legs.map((s) => s.m)),
    wait: Math.max(...legs.map((s) => s.s)),
    /** 9 of 10 pieces of the line point less far beside the way, in degrees. A zigzag around the way is exact, and still no clean line. */
    zigzag: tilts[Math.floor(tilts.length * 0.9)],
    /** So many metres per kilometre, the line goes back. */
    back: (back / at) * 1000,
    /** What the app says, compared with the truth. */
    length: store.getHike(id)!.distance / at,
  };
}
afterEach(() => void vi.useRealTimers());

/** On the way within some metres, no zigzag, no corner cut off, and the length is right. */
function expectClean(r: Awaited<ReturnType<typeof record>>, zigzag = 15) {
  expect(r.median).toBeLessThan(2.5);
  expect(r.most).toBeLessThan(5);
  expect(r.worst).toBeLessThan(12);
  expect(r.zigzag).toBeLessThan(zigzag);
  expect(Math.abs(r.length - 1)).toBeLessThan(0.07);
}
const SEEDS = [1, 2, 3];
/** The same trip three times, each with other errors of GPS. */
async function recordAll(trip: Trip) {
  const all = [];
  for (const seed of SEEDS) {
    all.push(await record({ ...trip, seed }));
    if (process.env.SHOW) console.log(expect.getState().currentTestName, seed, all.at(-1));
    vi.useRealTimers();
  }
  return all;
}

test.each<[string, Trip, step: number, zigzag: number]>([
  ['run with a low battery', { sport: 'run', minutes: 37, speed: () => 2.6, level: 0.12, looks: (s) => s % 600 < 15 }, 20, 10],
  ['run that was started as a hike', { sport: 'hike', minutes: 37, speed: () => 2.6 }, 20, 10],
  ['slow climb', { sport: 'hike', minutes: 60, speed: () => 0.4 }, 15, 30],
  // Without the direction, it is half of the zigzag of the positions themselves.
  ['hike while the phone does not say the speed', { sport: 'hike', minutes: 45, speed: () => 1.1, silent: (s) => s > 300 }, 15, 20],
])('a %s is clean and has no gaps', async (_, trip, step, zigzag) => {
  for (const r of await recordAll(trip)) {
    expectClean(r, zigzag);
    expect(r.step).toBeLessThan(step);
    expect(r.wait).toBeLessThan(40);
  }
});

test('someone slow who passes the same place again on hairpins keeps the whole way', async () => {
  for (const seed of [4, 10, 18, 20, 21]) {
    const r = await record({ sport: 'hike', minutes: 60, speed: () => 0.4, seed });
    vi.useRealTimers();
    expect(r.wait).toBeLessThan(40);
    expect(r.length).toBeGreaterThan(0.99);
  }
});

test('neither are there gaps if the step counter says nothing, or that nobody moves', async () => {
  for (const count of [0, null]) {
    for (const r of await recordAll({ sport: 'hike', minutes: 45, speed: () => 1.1, steps: () => count })) {
      expectClean(r);
      expect(r.step).toBeLessThan(15);
    }
    // So slow, it takes a while until it is sure. Who comes back in that time seems to have stood still.
    for (const r of await recordAll({ sport: 'hike', minutes: 45, speed: () => 0.4, steps: () => count })) {
      expect(r.median).toBeLessThan(2.5);
      expect(r.most).toBeLessThan(5);
      expect(r.worst).toBeLessThan(12);
      // An angle. With points so close together, 35° are only 2 m to the side.
      expect(r.zigzag).toBeLessThan(35);
      expect(r.step).toBeLessThan(15);
      expect(Math.abs(r.length - 1)).toBeLessThan(0.15);
    }
  }
});

test.each<[string, Trip]>([
  ['hike with breaks', { sport: 'hike', minutes: 90, speed: (s) => (s % 1200 < 180 ? 0 : 1.1) }],
  ['hike with breaks, without a step counter', { sport: 'hike', minutes: 90, speed: (s) => (s % 1200 < 180 ? 0 : 1.1), steps: () => null }],
  ['ride with stops', { sport: 'ride', minutes: 40, speed: (s) => (s % 300 < 40 ? 0 : 6), steps: () => 0 }],
])('a %s has no zigzag where the person stands still', async (_, trip) => {
  for (const r of await recordAll(trip)) {
    expectClean(r);
    expect(r.back).toBeLessThan(0.5);
    expect(r.step).toBeLessThan(35);
    // 5 % too short is a ride with a tight bend every 60 m. Between two points, the line is straight.
    expect(Math.abs(r.length - 1)).toBeLessThan(trip.sport === 'ride' ? 0.05 : 0.02);
  }
});

test('a run between houses has no hooks at the traffic lights', async () => {
  for (const r of await recordAll({ sport: 'run', minutes: 40, speed: (s) => (s % 180 < 30 ? 0 : 2.8), gps: () => 9 })) {
    expect(r.most).toBeLessThan(8);
    expect(r.zigzag).toBeLessThan(15);
    expect(r.back).toBeLessThan(0.5);
    expect(Math.abs(r.length - 1)).toBeLessThan(0.04);
  }
});

test('a forest makes the track rougher, but not longer', async () => {
  for (const r of await recordAll({ sport: 'hike', minutes: 60, speed: () => 1.1, gps: (s) => (s % 1200 < 600 ? 14 : 4) })) {
    expect(r.most).toBeLessThan(8);
    expect(r.zigzag).toBeLessThan(25);
    expect(r.step).toBeLessThan(40);
    expect(Math.abs(r.length - 1)).toBeLessThan(0.03);
  }
});

test('a very weak signal is better than none', async () => {
  for (const r of await recordAll({ sport: 'run', minutes: 30, speed: () => 2.6, gps: (s) => (s > 600 && s < 1200 ? 25 : 4) })) {
    expect(r.median).toBeLessThan(2.5);
    expect(r.worst).toBeLessThan(35);
    expect(r.zigzag).toBeLessThan(15);
    expect(r.wait).toBeLessThan(40);
    expect(Math.abs(r.length - 1)).toBeLessThan(0.04);
  }
});

test('without any signal, a straight line is better than positions from Wi-Fi', async () => {
  for (const r of await recordAll({ sport: 'run', minutes: 30, speed: () => 2.6, gps: (s) => (s > 600 && s < 780 ? null : 4) })) {
    expect(r.most).toBeLessThan(5);
    expect(r.worst).toBeLessThan(12);
    expect(r.wait).toBeLessThan(200);
  }
});

/** 45 minutes in a hut, and the recording goes on. */
const inHut = (s: number) => s > 1800 && s < 4500;
const hut = (gps: number | null, more: Partial<Trip> = {}): Trip => ({
  sport: 'hike', minutes: 105, speed: (s) => (inHut(s) ? 0 : 1.1), gps: (s) => (inHut(s) ? gps : 4), ...more,
});
/** Every five minutes, someone takes some steps. */
const restless: Trip['steps'] = (s, v) => (v > 0 ? 1.8 : s % 300 < 12 ? 1.5 : 0);
/** GPS says it is exact, but is three times as far off. */
const lies: Trip['lies'] = (s) => (inHut(s) ? 3 : 1);

// Without leaving out the stop, the track was 48 to 76 % too long.
test.each<[string, Trip]>([
  ['15 m', hut(15)],
  ['25 m', hut(25)],
  ['no GPS at all', hut(null)],
  ['15 m, without a step counter', hut(15, { steps: () => null })],
  ['15 m, somebody walks around and looks at the map', hut(15, { steps: restless, looks: (s) => s % 200 < 60 })],
  ['8 m that are really 24', hut(8, { lies })],
  ['8 m that are really 24, somebody walks around', hut(8, { lies, steps: restless })],
  ['8 m that are really 24, without a step counter', hut(8, { lies, steps: () => null })],
])('a long break under a roof makes no track of its own: %s', async (_, trip) => {
  for (const r of await recordAll(trip)) {
    expect(r.most).toBeLessThan(5);
    expect(r.zigzag).toBeLessThan(15);
    expect(r.worst).toBeLessThan(25); // In the hut itself.
    expect(Math.abs(r.length - 1)).toBeLessThan(0.03);
  }
});

test('nor does a recording that starts there', async () => {
  for (const r of await recordAll({ sport: 'hike', minutes: 60, speed: (s) => (s < 900 ? 0 : 1.1), gps: (s) => (s < 900 ? 25 : 4) })) {
    expect(r.most).toBeLessThan(5);
    expect(r.zigzag).toBeLessThan(15);
    expect(r.worst).toBeLessThan(25); // The first point, which is only as good as GPS is there.
    expect(Math.abs(r.length - 1)).toBeLessThan(0.05);
  }
});
