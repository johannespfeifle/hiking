import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Fix } from '../src/lib/geo';

/** The recorder of the iPhone, see `modules/background-session`. What the app makes of whole hikes is in replay.test.ts. */
const phone = vi.hoisted(() => {
  const listeners: ((state: string) => void)[] = [];
  const app = { currentState: 'active', addEventListener: (_: string, l: (state: string) => void) => void listeners.push(l) };
  return {
    app, level: 0.8, exact: undefined as number | undefined, on: false, metres: 0, collect: 0, isWorkout: false, starts: 0, waiting: [] as Fix[], granted: true, network: 'CTRadioAccessTechnologyLTE', seconds: 0, steps: 50,
    /** A route is being followed. */
    follows: false,
    followed: 0,
    tell: async () => {},
    goes: async (state: string) => {
      app.currentState = state;
      listeners.forEach((l) => l(state));
      await vi.advanceTimersByTimeAsync(10);
    },
  };
});
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: phone.app }));
vi.mock('expo-battery', () => ({
  getBatteryLevelAsync: async () => phone.level,
  getPowerStateAsync: async () => ({ batteryLevel: phone.level, batteryState: 1, lowPowerMode: false }),
  BatteryState: { UNPLUGGED: 1, CHARGING: 2, FULL: 3 },
}));
vi.mock('expo-location', () => ({ hasServicesEnabledAsync: async () => true, requestForegroundPermissionsAsync: async () => ({ granted: phone.granted }) }));
vi.mock('../src/services/gps', () => ({
  startGps: async (metres: number, collect: number, isWorkout: boolean) =>
    void Object.assign(phone, { metres, collect, isWorkout, on: true, starts: phone.starts + (phone.on ? 0 : 1) }),
  stopGps: async () => void Object.assign(phone, { on: false, waiting: [] }),
  isGpsOn: async () => phone.on,
  onFixes: (tell: () => Promise<void>) => void (phone.tell = tell),
  takeFixes: async () => phone.waiting.splice(0),
  countSteps: async () => phone.steps,
  isLocked: async () => true,
  usage: async () => ({ seconds: (phone.seconds += 0.5), wakeups: phone.seconds * 20, joules: phone.seconds * 2, network: phone.network, battery: phone.exact, brightness: 0.666 }),
}));
vi.mock('../src/services/mapStyles', () => ({ OVERLAYS: { trails: {} }, overlaySetting: (key: string) => key, toBasemap: () => 'hiking' }));
vi.mock('../src/services/navigation', () => ({
  getNavigation: () => (phone.follows ? {} : null), setNavigation: () => {}, followFixes: (fixes: Fix[]) => void (phone.followed += fixes.length),
}));
vi.mock('../src/data', async () => ({ store: (await import('./helpers')).testStore() }));

const { store } = await import('../src/data');
const { changeSport, finishHike, lastSport, pauseHike, recoverHike, resumeHike, setDetail, startHike, updateGps } = await import('../src/services/recording');
const { getMap } = await import('../src/services/mapState');
const { batteryText } = await import('../src/lib/batteryLog');

let metres = 0;
/** Walks at 1 m/s, and the phone measures every 5 m. It only tells the app if it would. */
async function walk(seconds: number, tells = true) {
  for (let s = 5; s <= seconds; s += 5) {
    await vi.advanceTimersByTimeAsync(5000);
    phone.waiting.push({ t: Date.now(), lat: 47 + (metres += 5) / 111195, lng: 9, ele: 500, accuracy: 4, speed: 1, baro: null });
    if (tells && phone.app.currentState === 'active') await phone.tell();
  }
  if (tells) await phone.tell();
}
const points = () => store.hikePoints(store.activeHike()!.id);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Math.ceil(Date.now() / 1000) * 1000);
  Object.assign(phone, { on: false, waiting: [], follows: false, followed: 0, starts: 0, granted: true, steps: 50 });
});
afterEach(async () => {
  await phone.goes('active');
  const hike = store.activeHike();
  if (hike) await finishHike(hike.id);
  vi.useRealTimers();
});

test('GPS starts once and stays as it is, whatever happens until the end', async () => {
  const id = await startHike().then(() => store.activeHike()!.id);
  expect(phone).toMatchObject({ on: true, metres: 3, collect: 120_000, starts: 1 });
  await walk(60);
  await phone.goes('background');
  phone.level = 0.07;
  await walk(600);
  await vi.advanceTimersByTimeAsync(45 * 60_000);
  await walk(60);
  await phone.goes('active');
  expect(phone).toMatchObject({ on: true, metres: 3, collect: 120_000, starts: 1 });
  expect(store.hikePoints(id)).toHaveLength(144);
  await finishHike(id);
  expect(phone.on).toBe(false);
  expect(store.getHike(id)!.distance).toBeGreaterThan(700);
  phone.level = 0.8;
});

test('a position that comes before the recording exists is not lost', async () => {
  const start = startHike();
  await phone.tell();
  phone.waiting.push({ t: Date.now(), lat: 47, lng: 9, ele: 500, accuracy: 5, speed: 0, baro: null });
  await phone.tell();
  vi.setSystemTime(Date.now() + 1000);
  phone.waiting.push({ t: Date.now(), lat: 47, lng: 9, ele: 500, accuracy: 5, speed: 0, baro: null });
  await start;
  await phone.tell();
  expect(points()).toHaveLength(1);
});

test('without the permission, there is no recording', async () => {
  phone.granted = false;
  await expect(startHike()).rejects.toThrow('Allow it');
  expect(store.activeHike()).toBeNull();
  expect(phone.on).toBe(false);
});

test('a pause and the end take in what the phone has collected until then', async () => {
  await startHike();
  const { id } = store.activeHike()!;
  await phone.goes('background');
  await walk(60, false);
  expect(points()).toHaveLength(0);
  await pauseHike(id);
  expect(phone.on).toBe(false);
  expect(points()).toHaveLength(12);
  metres += 300;
  await vi.advanceTimersByTimeAsync(600_000);
  await resumeHike(id);
  await walk(60, false);
  await finishHike(id);
  expect(store.hikePoints(id).map((p) => p.segment)).toEqual([...Array(12).fill(0), ...Array(12).fill(1)]);
  expect(store.getHike(id)!.distance).toBeCloseTo(110, 0); // The way during the pause does not count.
});

test('whoever opens the app sees at once where they are, and that is where the line ends', async () => {
  await startHike();
  await walk(30);
  await phone.goes('background');
  await walk(60, false);
  await phone.goes('active');
  expect(points()).toHaveLength(18);
  expect(points().at(-1)!.lat).toBeCloseTo(47 + metres / 111195, 5);
  expect(getMap().here).toBeNull();
});

test('right after a stop, the map already shows where GPS says they are, and only the line waits', async () => {
  await startHike();
  await walk(30);
  const count = points().length;
  phone.steps = 0;
  const sees = async (ahead: number, more: Partial<Fix> = {}) => {
    await vi.advanceTimersByTimeAsync(5000);
    phone.waiting.push({ t: Date.now(), lat: 47 + (metres + ahead) / 111195, lng: 9, ele: 500, accuracy: 6, speed: 0.2, baro: null, ...more });
    await phone.tell();
    return getMap().here && Math.round((getMap().here!.lat - 47) * 111195 - metres);
  };
  // From Wi-Fi, and too rough.
  expect(await sees(60, { speed: -1, accuracy: 30 })).toBeNull();
  expect(await sees(60, { accuracy: 50 })).toBeNull();
  expect(await sees(6)).toBe(6);
  expect(await sees(8)).toBe(6);
  expect(await sees(12)).toBe(12);
  expect(points()).toHaveLength(count);
  phone.steps = 50;
  metres += 12;
  await walk(5);
  expect(points().length).toBeGreaterThan(count);
  expect(getMap().here).toBeNull();
  phone.steps = 0;
  expect(await sees(7)).toBe(7);
  await phone.goes('background');
  expect(getMap().here).toBeNull();
});

test('with a route, positions come sooner, and for the faster ones even more', async () => {
  await startHike('hike');
  phone.follows = true;
  await updateGps();
  expect(phone).toMatchObject({ metres: 3, collect: 60_000 });
  await changeSport('run');
  expect(phone).toMatchObject({ metres: 3, collect: 30_000 });
  await changeSport('ride');
  expect(phone).toMatchObject({ metres: 6, collect: 15_000, starts: 1 });
  await walk(50);
  expect(phone.followed).toBe(10);
  expect(points()).toHaveLength(5);
});

test('with the app open, the map is only drawn again when someone moved so far that it shows', async () => {
  // A hike tells a position every 3 m. On this map, 3 m are about one point of the screen.
  setDetail(3);
  await startHike('hike');
  const counts: number[] = [];
  const go = async (times: number) => {
    for (let i = 0; i < times; i++) {
      await walk(5);
      counts.push(phone.waiting.length);
    }
  };
  // The first one is there at once. `walk` tells each position twice.
  await go(7);
  expect(counts).toEqual([0, 1, 0, 1, 0, 1, 0]);
  await go(1);
  const before = points().length;
  // Who looks closer sees at once what has waited.
  setDetail(0.5);
  await vi.advanceTimersByTimeAsync(0);
  expect(phone.waiting).toHaveLength(0);
  expect(points()).toHaveLength(before + 1);
  setDetail(3);
  await go(1);
  expect(phone.waiting).toHaveLength(1);
  // Nothing waits when the phone is locked, or when the hike ends.
  await phone.goes('background');
  await vi.advanceTimersByTimeAsync(0);
  expect(phone.waiting).toHaveLength(0);
  setDetail(0);
});

test('iOS is told that a run is a workout, but not a hike', async () => {
  await startHike('run');
  expect(phone.isWorkout).toBe(true);
  await changeSport('hike');
  expect(phone).toMatchObject({ isWorkout: false, starts: 1 });
});

test('the circle starts the sport from the last time, also after a change on the way', async () => {
  await startHike('hike');
  const { id } = store.activeHike()!;
  await changeSport('run');
  expect(store.getHike(id)).toMatchObject({ sport: 'run', status: 'recording', name: expect.stringMatching(/_Run$/) });
  await finishHike(id);
  expect(lastSport()).toBe('run');
  await startHike();
  expect(store.activeHike()!.sport).toBe('run');
  await changeSport('hike');
});

test('if iOS ended the app, the recording goes on when it is opened again, without a line over the gap', async () => {
  await startHike();
  const { id } = store.activeHike()!;
  await walk(60);
  phone.on = false;
  await vi.advanceTimersByTimeAsync(30 * 60_000);
  metres += 2000;
  await recoverHike();
  expect(phone.on).toBe(true);
  await walk(60);
  expect(store.activeHike()).toMatchObject({ status: 'recording', segment: 1 });
  await finishHike(id);
  expect(store.getHike(id)!.distance).toBeCloseTo(110, 0);
  expect(store.powerLog(id).map((e) => e.event).filter(Boolean)).toEqual(['start', 'restart', 'resume', 'end']);
});

test('but not the next day', async () => {
  await startHike();
  await walk(60);
  phone.on = false;
  await vi.advanceTimersByTimeAsync(10 * 3_600_000);
  await recoverHike();
  expect(store.activeHike()!.status).toBe('paused');
  expect(phone.on).toBe(false);
});

test('the battery log says what the app itself used, and in which network the phone was', async () => {
  await startHike();
  const { id } = store.activeHike()!;
  await phone.goes('background');
  for (let i = 0; i < 30; i++) await walk(120);
  phone.network = '';
  phone.level = 0.75;
  for (let i = 0; i < 15; i++) await walk(120);
  await finishHike(id);
  phone.network = 'CTRadioAccessTechnologyLTE';
  phone.level = 0.8;
  const log = store.powerLog(id);
  // The brightness of a screen that is off says nothing.
  expect(log.map((e) => e.brightness).filter(Boolean)).toEqual([0.67]);
  expect(log[0]).toMatchObject({ event: 'start', gps: 'exact', level: 0.8 });
  const text = batteryText('Walk', '', log);
  expect(text).toContain('Goal: at most 5 % per hour');
  expect(text).toMatch(/It computed for \d+ s, and was woken up \d+ times\n {2}That took about 0\.\d\d % of a battery\nMobile network\n {2}LTE: 1 h 0\d\n {2}none: 2\d min/);
});

test('the battery log prefers the exact level of the phone', async () => {
  phone.exact = 0.8312;
  await startHike();
  const { id } = store.activeHike()!;
  phone.exact = 0.82;
  await phone.goes('background');
  await finishHike(id);
  phone.exact = undefined;
  expect(store.powerLog(id).map((e) => e.level)).toEqual([0.83, 0.82, 0.82]);
});
