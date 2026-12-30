import { afterEach, beforeEach, expect, test, vi } from 'vitest';

/** What the phone answers: after how many milliseconds, how exactly, and how old the position is. */
type Answer = { after: number; accuracy: number; age?: number };
const phone = vi.hoisted(() => {
  const listeners: ((state: string) => void)[] = [];
  const app = { currentState: 'active', addEventListener: (_: string, l: (state: string) => void) => void listeners.push(l) };
  return {
    answers: [] as Answer[], asked: 0, app, level: 0.8, pressures: [] as number[], exactness: 0, locked: true, moved: null as ((points: unknown) => Promise<void>) | null,
    /** Locks the phone, or opens the app again. */
    goes: (state: string) => {
      app.currentState = state;
      listeners.forEach((l) => l(state));
    },
  };
});

vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: phone.app }));
vi.mock('expo-battery', () => ({
  getBatteryLevelAsync: async () => phone.level,
  getPowerStateAsync: async () => ({ batteryLevel: phone.level, batteryState: 1, lowPowerMode: false }),
  BatteryState: { UNPLUGGED: 1, CHARGING: 2, FULL: 3 },
}));
vi.mock('expo-task-manager', () => ({ defineTask: (_: string, task: (points: unknown) => Promise<void>) => void (phone.moved = task) }));
vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, High: 4, Highest: 5 },
  ActivityType: { Fitness: 3 },
  hasServicesEnabledAsync: async () => true,
  requestForegroundPermissionsAsync: async () => ({ granted: true }),
  // Someone who stands still gets no updates, because those only come after some metres.
  startLocationUpdatesAsync: async (_: string, options: { accuracy: number }) => void (phone.exactness = options.accuracy),
  hasStartedLocationUpdatesAsync: async () => true,
  stopLocationUpdatesAsync: async () => {},
  getCurrentPositionAsync: () => {
    const { after, accuracy, age = 0 } = phone.answers[Math.min(phone.asked, phone.answers.length - 1)];
    phone.asked++;
    return new Promise((resolve) =>
      setTimeout(() => resolve({ timestamp: Date.now() - age, coords: { latitude: 47, longitude: 9, accuracy, altitude: 500 } }), after),
    );
  },
}));
vi.mock('../src/services/backgroundSession', () => ({ startSession: async () => {}, stopSession: async () => {}, isLocked: async () => phone.locked, takePressures: async () => phone.pressures.splice(0) }));
vi.mock('../src/services/seaLevel', () => ({ toSeaLevel: async (at: unknown[]) => at.map(() => 500) }));
vi.mock('../src/services/mapStyles', () => ({ OVERLAYS: { trails: {} }, overlaySetting: (key: string) => key, toBasemap: () => 'hiking' }));
vi.mock('../src/services/navigation', () => ({ getNavigation: () => null, setNavigation: () => {}, followFixes: () => {} }));
vi.mock('../src/data', async () => ({ store: (await import('./helpers')).testStore() }));

const { store } = await import('../src/data');
const { finishHike, pauseHike, resumeHike, startHike, updateGps } = await import('../src/services/recording');

beforeEach(() => {
  vi.useFakeTimers();
  phone.asked = 0;
});
afterEach(async () => {
  phone.answers = [{ after: 0, accuracy: 5 }];
  const hike = store.activeHike();
  if (hike) await Promise.all([finishHike(hike.id), vi.advanceTimersByTimeAsync(5000)]);
  vi.useRealTimers();
});

/** Starts a hike and stands still. */
async function stand(seconds: number, ...answers: Answer[]) {
  phone.answers = answers;
  await startHike();
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  return store.hikePoints(store.activeHike()!.id).length;
}

test('the first position counts, even if the phone needs long to find it', async () => {
  expect(await stand(15, { after: 9000, accuracy: 8 })).toBe(1);
});

test('someone who stands still gets a first point once the position is good enough', async () => {
  expect(await stand(40, { after: 2000, accuracy: 80 }, { after: 2000, accuracy: 60 }, { after: 2000, accuracy: 12 })).toBe(1);
});

test('without a good position, the phone is not asked forever', async () => {
  expect(await stand(600, { after: 1000, accuracy: 90 })).toBe(0);
  const { asked } = phone;
  expect(asked).toBeLessThan(40);
  await vi.advanceTimersByTimeAsync(600_000);
  expect(phone.asked).toBe(asked);
});

test('one point is enough, and an old position is not one', async () => {
  expect(await stand(60, { after: 100, accuracy: 5, age: 300_000 }, { after: 100, accuracy: 5 })).toBe(1);
  expect(phone.asked).toBe(2);
});

test('after a break, the walk goes on with a point of its own', async () => {
  expect(await stand(5, { after: 100, accuracy: 5 })).toBe(1);
  const { id } = store.activeHike()!;
  await Promise.all([pauseHike(id), vi.advanceTimersByTimeAsync(5000)]);
  phone.answers = [{ after: 7000, accuracy: 9 }];
  await resumeHike(id);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(store.hikePoints(id).at(-1)?.segment).toBe(store.activeHike()!.segment);
});

test('a hike that ends before the first position is asked for nothing more', async () => {
  expect(await stand(3, { after: 1000, accuracy: 90 })).toBe(0);
  await Promise.all([finishHike(store.activeHike()!.id), vi.advanceTimersByTimeAsync(5000)]);
  const { asked } = phone;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(phone.asked).toBe(asked);
});

/** Walks for a while: every minute some new points arrive, each 10 m further. */
let walked = 0;
async function walk(minutes: number, accuracy = 5) {
  for (let i = 0; i < minutes; i++) {
    await vi.advanceTimersByTimeAsync(60_000);
    const locations = [3, 2, 1, 0].map((n) => ({
      timestamp: Date.now() - n * 15_000, coords: { latitude: 47 + ++walked * 0.0001, longitude: 9, accuracy, altitude: 500 },
    }));
    await phone.moved!({ data: { locations }, error: null });
  }
}

test('the battery log notes what changes, and little else', async () => {
  phone.level = 0.8;
  await stand(2, { after: 1000, accuracy: 5 });
  const { id } = store.activeHike()!;
  phone.goes('inactive');
  phone.goes('background');
  await walk(4);
  phone.level = 0.75;
  await walk(1);
  await walk(12);
  phone.goes('active');
  await vi.advanceTimersByTimeAsync(0);
  await Promise.all([finishHike(id), vi.advanceTimersByTimeAsync(5000)]);
  const log = store.powerLog(id);
  expect(log.map((e) => [e.event, e.level, e.screen, e.gps, e.wakes])).toEqual([
    ['start', 0.8, 'map', 'normal', 0],
    ['', 0.8, 'off', 'normal', 0], // It was only just locked, which the phone does not know yet.
    ['', 0.8, 'locked', 'normal', 1],
    ['', 0.75, 'locked', 'normal', 4],
    ['', 0.75, 'locked', 'normal', 5],
    ['', 0.75, 'locked', 'normal', 5],
    ['', 0.75, 'map', 'normal', 2],
    ['end', 0.75, 'map', 'normal', 0],
  ]);
  expect(log.reduce((sum, e) => sum + e.fixes, 0)).toBe(17 * 4);
  expect(JSON.stringify(log)).not.toMatch(/47\.|lat|lng/);
});

test('the battery log notes rests and pauses, and goes with its hike', async () => {
  await stand(2, { after: 1000, accuracy: 5 });
  const { id } = store.activeHike()!;
  await walk(2);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  await Promise.all([pauseHike(id), vi.advanceTimersByTimeAsync(5000)]);
  await resumeHike(id);
  await Promise.all([finishHike(id), vi.advanceTimersByTimeAsync(5000)]);
  expect(store.powerLog(id).map((e) => [e.event, e.gps])).toEqual([['start', 'normal'], ['', 'rest'], ['pause', 'off'], ['resume', 'normal'], ['end', 'normal']]);
  store.deleteHike(id);
  expect(store.powerLog(id)).toEqual([]);
});

test('the track stays exact however fast the battery falls, until it is low', async () => {
  const count = () => store.hikePoints(id).length;
  phone.level = 0.95;
  await stand(2, { after: 1000, accuracy: 5 });
  const { id } = store.activeHike()!;
  phone.goes('background');
  for (const level of [0.9, 0.8, 0.6, 0.4, 0.25]) {
    phone.level = level;
    await walk(5);
    expect(phone.exactness).toBe(4);
  }
  let before = count();
  await walk(5, 90);
  expect(count()).toBe(before);

  phone.level = 0.2;
  await walk(2);
  expect(phone.exactness).toBe(3);
  before = count();
  await walk(5, 90);
  expect(count() - before).toBe(20);

  // Points from the time of the saver may be rough, also if they are only handed over after it was turned off.
  await vi.advanceTimersByTimeAsync(10_000);
  store.setSetting('autoSaver', 'off');
  await updateGps();
  expect(phone.exactness).toBe(4);
  before = count();
  const rough = (ago: number) => ({ timestamp: Date.now() - ago, coords: { latitude: 47 + ++walked * 0.0001, longitude: 9, accuracy: 90, altitude: 500 } });
  await vi.advanceTimersByTimeAsync(20_000);
  await phone.moved!({ data: { locations: [rough(25_000), rough(0)] }, error: null });
  expect(count() - before).toBe(1);
  expect(store.powerLog(id).map((e) => e.gps).filter((g, i, all) => g !== all[i - 1])).toEqual(['normal', 'saver', 'normal']);
  phone.goes('active');
  store.setSetting('autoSaver', 'on');
});

test('the battery can also be left alone', async () => {
  store.setSetting('autoSaver', 'off');
  phone.level = 0.95;
  await stand(2, { after: 1000, accuracy: 5 });
  phone.goes('background');
  for (const level of [0.9, 0.2, 0.15]) {
    phone.level = level;
    await walk(5);
  }
  expect(phone.exactness).toBe(4);
  phone.goes('active');
  store.setSetting('autoSaver', 'on');
});

test('rough positions during a rest do not become a track, and the walk goes on after it', async () => {
  phone.level = 0.8;
  await stand(2, { after: 1000, accuracy: 5 });
  const { id } = store.activeHike()!;
  phone.goes('background');
  await walk(3);
  const before = store.hikePoints(id).length;
  await vi.advanceTimersByTimeAsync(6 * 60_000);
  expect(phone.exactness).toBe(3); // It rests.
  const near = (east: number) => ({ timestamp: Date.now(), coords: { latitude: 47 + walked * 0.0001, longitude: 9 + east, accuracy: 30, altitude: 340 } });
  await phone.moved!({ data: { locations: [near(0.0003)] }, error: null });
  expect(store.hikePoints(id)).toHaveLength(before);
  expect(phone.exactness).toBe(3);
  await vi.advanceTimersByTimeAsync(60_000);
  await phone.moved!({ data: { locations: [near(0.002)] }, error: null });
  expect(phone.exactness).toBe(4);
  await walk(1);
  expect(store.hikePoints(id)).toHaveLength(before + 4);
  phone.goes('active');
});

test('each point knows the height by the barometer, and heights without GPS are not trusted', async () => {
  phone.level = 0.8;
  await stand(2, { after: 1000, accuracy: 5 });
  const { id } = store.activeHike()!;
  // One reading every 4 s, for less than two minutes.
  phone.pressures = Array.from({ length: 24 }, (_, i) => [Date.now() + i * 4000, 95 - i * 0.01]).flat();
  await walk(3);
  const points = store.hikePoints(id);
  expect(points.at(0)).toMatchObject({ accuracy: 5, ele: 500, baro: null });
  // Those at 75 and 90 s.
  const measured = points.slice(1, 4).map((p) => p.baro!);
  expect(measured.every((h, i) => h > 500 && (i === 0 || h > measured[i - 1]))).toBe(true);
  expect(points.at(-1)!.baro).toBeNull(); // Nothing was measured for so long.
  phone.level = 0.1;
  await walk(2);
  expect(phone.exactness).toBe(3);
  await walk(1);
  expect(store.hikePoints(id).at(-1)).toMatchObject({ ele: null });
  phone.level = 0.8;
  await updateGps();
});
