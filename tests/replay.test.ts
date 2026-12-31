import { afterEach, expect, test, vi } from 'vitest';
import type { Motion } from '../src/lib/rest';
import type { Sport } from '../src/lib/types';

/**
 * Whole recordings on an imitated iPhone, compared with the way that was really walked. It does what the code of expo-location does: it only counts
 * positions with enough distance to the one before, and keeps them back in the background. With less than the best accuracy, it answers like a phone
 * in a town, without GPS.
 */
const phone = vi.hoisted(() => {
  const listeners: ((state: string) => void)[] = [];
  const app = { currentState: 'active', addEventListener: (_: string, l: (state: string) => void) => void listeners.push(l) };
  return {
    app, level: 0.8, position: null as unknown, moved: null as ((points: unknown) => Promise<void>) | null, feel: (_: Motion) => {},
    request: {} as { accuracy?: number; distanceInterval?: number; deferredUpdatesInterval?: number },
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
vi.mock('expo-task-manager', () => ({ defineTask: (_: string, task: (points: unknown) => Promise<void>) => void (phone.moved = task) }));
vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, High: 4, Highest: 5 },
  ActivityType: { Fitness: 3 },
  hasServicesEnabledAsync: async () => true,
  requestForegroundPermissionsAsync: async () => ({ granted: true }),
  startLocationUpdatesAsync: async (_: string, options: typeof phone.request) => void (phone.request = options),
  hasStartedLocationUpdatesAsync: async () => true,
  stopLocationUpdatesAsync: async () => {},
  getCurrentPositionAsync: async () => phone.position,
}));
vi.mock('../src/services/backgroundSession', () => ({
  startSession: async () => {}, stopSession: async () => {}, isLocked: async () => true, takePressures: async () => [],
  onMotion: (listener: typeof phone.feel) => void (phone.feel = listener),
}));
vi.mock('../src/services/seaLevel', () => ({ toSeaLevel: async (at: unknown[]) => at.map(() => 500) }));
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
  /** How exact GPS is then, in metres. Null without any. */
  gps?: (second: number) => number | null;
  /** The app is open then. */
  looks?: (second: number) => boolean;
  /** The phone does not say the speed then, although GPS is there. */
  silent?: (second: number) => boolean;
  /** What the motion sensor says. */
  feels?: (second: number) => Motion | null;
  /** GPS does not measure at full seconds. */
  odd?: boolean;
  level?: number;
  seed?: number;
}

async function record({ sport, minutes, speed, gps = () => 4, looks = () => false, silent = () => false, odd = false, feels = () => null, level = 0.8, seed = 7 }: Trip) {
  // From a full second on, like GPS.
  vi.useFakeTimers({ now: Math.ceil(Date.now() / 1000) * 1000 });
  await vi.advanceTimersByTimeAsync(24 * 3_600_000);
  const chance = dice(seed);
  const way = wayOf(minutes * 60 * 8, chance);
  phone.level = level;
  let at = 0;
  let error: Spot = [0, 0];
  let last: Spot | null = null;
  let handed = Date.now();
  let request: unknown = null;
  let waiting: unknown[] = [];
  const truth = () => way[Math.min(way.length - 1, Math.round(at))];
  const fix = ([x, y]: Spot, accuracy: number, v: number, late = 0) => ({
    timestamp: Date.now() + late, coords: { latitude: 47 + y / M, longitude: 9 + x / EAST, accuracy, speed: v, altitude: 500 },
  });
  phone.position = fix([0, 0], 5, 0);
  await startHike(sport);
  for (let second = 0; second < minutes * 60; second++) {
    const open = second < 10 || looks(second);
    if (open !== (phone.app.currentState === 'active')) phone.goes(open ? 'active' : 'background');
    const motion = feels(second);
    if (motion) phone.feel(motion);
    await vi.advanceTimersByTimeAsync(1000);
    const v = speed(second);
    at += v;
    const { accuracy = 0, distanceInterval = 0, deferredUpdatesInterval = 0 } = phone.request;
    const exact = gps(second);
    // The error of GPS changes slowly, over about 20 seconds.
    const size = (exact ?? 5) * 0.6;
    error = error.map((e) => e * 0.95 + size * 0.31 * chance.normal()) as Spot;
    const [x, y] = truth();
    let next = fix([x + error[0], y + error[1]], exact ?? 0, silent(second) ? -1 : v, odd ? 437 : 0);
    if (accuracy < 5 || exact === null || chance.even() < 0.03) {
      // From Wi-Fi: rarely, far off, and it does not always say so.
      if (chance.even() < 0.8 && accuracy < 5) continue;
      next = fix([x + 40 * chance.normal(), y + 40 * chance.normal()], [18, 30, 35, 65][Math.floor(chance.even() * 4)], -1, 10 + Math.floor(chance.even() * 980));
    }
    const here: Spot = [(next.coords.longitude - 9) * EAST, (next.coords.latitude - 47) * M];
    if (request === phone.request && last && Math.hypot(here[0] - last[0], here[1] - last[1]) < distanceInterval) continue;
    request = phone.request;
    last = here;
    waiting.push(next);
    if (!open && Date.now() - handed < deferredUpdatesInterval) continue;
    handed = Date.now();
    await phone.moved!({ data: { locations: waiting }, error: null });
    waiting = [];
  }
  phone.goes('active');
  phone.position = fix(truth(), 5, 0);
  await vi.advanceTimersByTimeAsync(1000);
  await phone.moved!({ data: { locations: [...waiting, phone.position] }, error: null });
  const { id } = store.activeHike()!;
  await Promise.all([finishHike(id), vi.advanceTimersByTimeAsync(5000)]);

  const points = store.hikePoints(id).map((p) => ({ ...p, x: (p.lng - 9) * EAST, y: (p.lat - 47) * M }));
  const real = way.slice(0, Math.round(at) + 1);
  const off = points.map((p) => Math.min(...real.map(([x, y]) => Math.hypot(x - p.x, y - p.y)))).sort((a, b) => a - b);
  const steps = points.slice(1).map((p, i) => ({ m: Math.hypot(p.x - points[i].x, p.y - points[i].y), s: (p.t - points[i].t) / 1000 }));
  return {
    count: points.length,
    median: off[off.length >> 1],
    most: off[Math.floor(off.length * 0.9)],
    worst: off.at(-1)!,
    step: Math.max(...steps.map((s) => s.m)),
    wait: Math.max(...steps.map((s) => s.s)),
    /** What the app says, compared with the truth. */
    length: store.getHike(id)!.distance / at,
  };
}
afterEach(() => void vi.useRealTimers());

/** On the way within some metres, no corner cut off, and the length is right. */
function expectClean(r: Awaited<ReturnType<typeof record>>) {
  expect(r.median).toBeLessThan(2.5);
  expect(r.most).toBeLessThan(5);
  expect(r.worst).toBeLessThan(12);
  expect(Math.abs(r.length - 1)).toBeLessThan(0.07);
}

// With the Saver mode there was before, such a run had about 100 points.
test.each([1, 2, 3])('a run in a town is clean, also with a low battery and settings from before (%i)', async (seed) => {
  store.setSetting('gps', 'saver');
  store.setSetting('autoSaver', 'on');
  const r = await record({ sport: 'run', minutes: 37, speed: () => 2.6, level: 0.12, looks: (s) => s % 600 < 15, seed });
  expectClean(r);
  expect(r.count).toBeGreaterThan(800);
  expect(r.step).toBeLessThan(20);
  expect(r.wait).toBeLessThan(10);
});

test('so is a run that was started as a hike', async () => {
  const r = await record({ sport: 'hike', minutes: 37, speed: () => 2.6 });
  expectClean(r);
  expect(r.step).toBeLessThan(20);
});

test('and a ride with stops', async () => {
  const r = await record({ sport: 'ride', minutes: 40, speed: (s) => (s % 300 < 40 ? 0 : 6) });
  expectClean(r);
  expect(r.step).toBeLessThan(40);
});

test.each([1, 2, 3])('a hike with breaks has no zigzag where the person sits (%i)', async (seed) => {
  const sits = (s: number) => s % 1200 < 180;
  const feels = (s: number) => (s % 1200 === 8 ? 'stands' : s % 1200 === 188 ? 'walks' : null);
  const r = await record({ sport: 'hike', minutes: 90, speed: (s) => (sits(s) ? 0 : 1.1), feels, seed });
  expectClean(r);
  expect(r.step).toBeLessThan(15);
});

test('a slow climb has no gaps, even if the motion sensor takes it for standing', async () => {
  const r = await record({ sport: 'hike', minutes: 60, speed: () => 0.5, feels: (s) => (s % 200 === 30 ? 'stands' : s % 200 === 170 ? 'walks' : null) });
  expectClean(r);
  expect(r.step).toBeLessThan(15);
});

test('a weak signal makes the track rougher, but not useless', async () => {
  const r = await record({ sport: 'run', minutes: 30, speed: () => 2.6, gps: (s) => (s > 600 && s < 1200 ? 25 : 4) });
  expect(r.median).toBeLessThan(2.5);
  expect(r.worst).toBeLessThan(45);
  expect(r.wait).toBeLessThan(40);
  expect(Math.abs(r.length - 1)).toBeLessThan(0.07);
});

test('without any signal, a line is better than positions from Wi-Fi', async () => {
  const r = await record({ sport: 'run', minutes: 30, speed: () => 2.6, gps: (s) => (s > 600 && s < 780 ? null : 4) });
  expect(r.most).toBeLessThan(5);
  expect(r.worst).toBeLessThan(45);
  expect(r.wait).toBeLessThan(200);
});

test('nor does it matter if the phone does not say the speed for a while', async () => {
  const r = await record({ sport: 'run', minutes: 30, speed: () => 2.6, silent: (s) => (s > 300 && s < 1200) || s % 3 === 0 });
  expectClean(r);
  expect(r.step).toBeLessThan(20);
  expect(r.wait).toBeLessThan(10);
});

test('a phone that gives no sign of GPS at all has fewer points, but good ones', async () => {
  const r = await record({ sport: 'run', minutes: 30, speed: () => 2.6, silent: (s) => s > 300 && s < 1200, odd: true });
  expectClean(r);
  expect(r.wait).toBeLessThan(20);
});

/** 45 minutes in a hut, and the recording goes on. */
const inHut = (s: number) => s > 1800 && s < 4500;
const hut = (gps: number | null): Trip => ({
  sport: 'hike', minutes: 105, speed: (s) => (inHut(s) ? 0 : 1.1), gps: (s) => (inHut(s) ? gps : 4),
  feels: (s) => (s === 1812 ? 'stands' : s === 4506 ? 'walks' : null),
});

// Without leaving out the stop, the track was 48 to 76 % too long.
test.each([15, 25, null])('a long break under a roof makes no track of its own (%s m)', async (gps) => {
  for (const seed of [1, 2]) {
    const r = await record({ ...hut(gps), seed });
    expect(r.most).toBeLessThan(5);
    expect(r.worst).toBeLessThan(45);
    expect(Math.abs(r.length - 1)).toBeLessThan(0.05);
    vi.useRealTimers();
  }
});

test('nor if people pick up the phone there, or look at the map', async () => {
  const feels = (s: number) => (inHut(s) && s % 300 === 12 ? 'stands' : (inHut(s) && s % 300 === 0) || s === 4506 ? 'walks' : null);
  const r = await record({ ...hut(25), feels, looks: (s) => s % 200 < 60 });
  expect(r.most).toBeLessThan(5);
  expect(r.worst).toBeLessThan(20);
  expect(Math.abs(r.length - 1)).toBeLessThan(0.05);
});

test('nor if the recording starts there', async () => {
  const r = await record({ sport: 'hike', minutes: 60, speed: (s) => (s < 900 ? 0 : 1.1), gps: (s) => (s < 900 ? 25 : 4), feels: (s) => (s === 5 ? 'stands' : s === 906 ? 'walks' : null) });
  expect(r.most).toBeLessThan(5);
  expect(r.worst).toBeLessThan(25); // The first point, which is only as good as GPS is there.
  expect(Math.abs(r.length - 1)).toBeLessThan(0.05);
});

test.each<[string, Trip['feels']]>([
  ['always says that the person stands', (s) => (s === 20 ? 'stands' : null)],
  ['changes its mind all the time', (s) => (s % 50 === 0 ? 'stands' : s % 50 === 25 ? 'walks' : null)],
  ['says nothing', () => null],
])('nothing is missing if the motion sensor %s', async (_, feels) => {
  const r = await record({ sport: 'hike', minutes: 45, speed: () => 1.1, feels });
  expectClean(r);
  expect(r.step).toBeLessThan(35); // At worst, a hairpin bend is cut off.
  expect(r.count).toBeGreaterThan(480);
});
