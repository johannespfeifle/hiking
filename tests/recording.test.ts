import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Motion } from '../src/lib/rest';

/** What the phone answers: after how many milliseconds, how exactly, and how old the position is. */
type Answer = { after: number; accuracy: number; age?: number };
const phone = vi.hoisted(() => {
  const listeners: ((state: string) => void)[] = [];
  const app = { currentState: 'active', addEventListener: (_: string, l: (state: string) => void) => void listeners.push(l) };
  return {
    answers: [] as Answer[], asked: 0, app, level: 0.8, pressures: [] as number[], locked: true, moved: null as ((points: unknown) => Promise<void>) | null,
    /** Tells the app what the motion sensor notices. */
    feel: (_: Motion) => {},
    /** The barometer is off then, and every step counts. */
    resting: false,
    /** A route is being followed. */
    follows: false,
    /** What the app asked for last. */
    request: {} as { accuracy?: number; distanceInterval?: number; deferredUpdatesInterval?: number },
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
  startLocationUpdatesAsync: async (_: string, options: typeof phone.request) => void (phone.request = options),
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
vi.mock('../src/services/backgroundSession', () => ({
  startSession: async (resting: boolean) => void (phone.resting = resting),
  stopSession: async () => {},
  onMotion: (listener: typeof phone.feel) => void (phone.feel = listener),
  isLocked: async () => phone.locked,
  takePressures: async () => phone.pressures.splice(0),
}));
vi.mock('../src/services/seaLevel', () => ({ toSeaLevel: async (at: unknown[]) => at.map(() => 500) }));
vi.mock('../src/services/mapStyles', () => ({ OVERLAYS: { trails: {} }, overlaySetting: (key: string) => key, toBasemap: () => 'hiking' }));
vi.mock('../src/services/navigation', () => ({ getNavigation: () => (phone.follows ? {} : null), setNavigation: () => {}, followFixes: () => {} }));
vi.mock('../src/data', async () => ({ store: (await import('./helpers')).testStore() }));

const { store } = await import('../src/data');
const { changeSport, finishHike, lastSport, pauseHike, resumeHike, startHike, updateGps } = await import('../src/services/recording');
const { getMap } = await import('../src/services/mapState');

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

/** Walks for a while: every minute some new points arrive, each 11 m further, or more. */
let walked = 0;
async function walk(minutes: number, accuracy = 5, steps = 1) {
  for (let i = 0; i < minutes; i++) {
    await vi.advanceTimersByTimeAsync(60_000);
    const locations = [3, 2, 1, 0].map((n) => ({
      timestamp: Date.now() - n * 15_000, coords: { latitude: 47 + (walked += steps) * 0.0001, longitude: 9, accuracy, altitude: 500 },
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
    ['start', 0.8, 'map', 'live', 0],
    ['', 0.8, 'off', 'normal', 0], // It was only just locked, which the phone does not know yet.
    ['', 0.8, 'locked', 'normal', 1],
    ['', 0.75, 'locked', 'normal', 4],
    ['', 0.75, 'locked', 'normal', 5],
    ['', 0.75, 'locked', 'normal', 5],
    ['', 0.75, 'map', 'live', 2],
    ['end', 0.75, 'map', 'live', 0],
  ]);
  expect(log.reduce((sum, e) => sum + e.fixes, 0)).toBe(17 * 4);
  expect(log.reduce((sum, e) => sum + e.kept!, 0)).toBe(17 * 4);
  expect(log[3].accuracy).toBe(5);
  expect(JSON.stringify(log)).not.toMatch(/47\.|lat|lng/);
});

test('the battery log notes rests and pauses, and goes with its hike', async () => {
  await stand(2, { after: 1000, accuracy: 5 });
  const { id } = store.activeHike()!;
  phone.goes('background');
  await walk(2);
  phone.feel('stands');
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(phone.request).toMatchObject({ accuracy: 3, distanceInterval: 30 });
  phone.goes('active');
  await vi.advanceTimersByTimeAsync(0);
  await Promise.all([pauseHike(id), vi.advanceTimersByTimeAsync(5000)]);
  await resumeHike(id);
  await Promise.all([finishHike(id), vi.advanceTimersByTimeAsync(5000)]);
  expect(store.powerLog(id).map((e) => [e.event, e.gps])).toEqual([
    // The looks of GPS show how the battery does meanwhile, but only every 5 minutes if nothing changes.
    ['start', 'live'], ['', 'normal'], ['', 'normal'], ['', 'rest'], ['', 'rest'], ['', 'live'], ['pause', 'off'], ['resume', 'live'], ['end', 'live'],
  ]);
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
    expect(phone.request.accuracy).toBe(4);
  }
  let before = count();
  await walk(5, 90);
  expect(count()).toBe(before);

  phone.level = 0.2;
  await walk(2);
  expect(phone.request.accuracy).toBe(3);
  await walk(1, 90, 3);
  before = count();
  await walk(5, 90, 3);
  expect(count() - before).toBe(20);

  // Points from the time of the saver may be rough, also if they are only handed over after it was turned off.
  await vi.advanceTimersByTimeAsync(10_000);
  store.setSetting('autoSaver', 'off');
  await updateGps();
  expect(phone.request.accuracy).toBe(4);
  before = count();
  const rough = (ago: number) => ({ timestamp: Date.now() - ago, coords: { latitude: 47 + ++walked * 0.0001, longitude: 9, accuracy: 90, altitude: 500 } });
  await vi.advanceTimersByTimeAsync(20_000);
  await phone.moved!({ data: { locations: [rough(25_000), rough(0)] }, error: null });
  expect(count() - before).toBe(1);
  expect(store.powerLog(id).map((e) => e.gps).filter((g, i, all) => g !== all[i - 1])).toEqual(['live', 'normal', 'saver', 'normal']);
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
  expect(phone.request.accuracy).toBe(4);
  phone.goes('active');
  store.setSetting('autoSaver', 'on');
});

test('each point knows the height by the barometer, and heights without GPS are not trusted', async () => {
  phone.level = 0.8;
  await stand(2, { after: 1000, accuracy: 5 });
  const { id } = store.activeHike()!;
  phone.goes('background');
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
  expect(phone.request.accuracy).toBe(3);
  await walk(1);
  expect(store.hikePoints(id).at(-1)).toMatchObject({ ele: null });
  phone.level = 0.8;
  await updateGps();
  phone.goes('active');
});

/**
 * An iPhone, one second after the other. As in the code of expo-location: it only counts positions with enough distance to the one before,
 * and while the app is closed it keeps them back until a new one is late enough. A changed request brings a position at once. When GPS was
 * off, that is still the rough one. The motion sensor needs `LATE` seconds, and does not notice what is in `misses`.
 */
const LATE = 8;
const NEW_IPHONE = {
  at: 0, last: null as number | null, handed: 0, waiting: [] as unknown[], request: {}, hadGps: true, seconds: 0, moves: false,
  roof: false, misses: [] as Motion[],
  /** For how many seconds GPS was on. */
  gps: 0,
};
const iphone = { ...NEW_IPHONE };
async function seconds(n: number, speed: number, ride = false) {
  for (let i = 0; i < n; i++) {
    await vi.advanceTimersByTimeAsync(1000);
    iphone.at += speed;
    const moves = speed !== 0 && !ride;
    iphone.seconds = moves === iphone.moves ? iphone.seconds + 1 : 1;
    iphone.moves = moves;
    const motion = moves ? 'walks' : 'stands';
    if (iphone.seconds === LATE && !iphone.misses.includes(motion)) phone.feel(motion);

    const { accuracy = 0, distanceInterval = 0, deferredUpdatesInterval = 0 } = phone.request;
    const hasGps = accuracy >= 4;
    const isExact = hasGps && iphone.hadGps && !iphone.roof;
    iphone.gps += hasGps ? 1 : 0;
    iphone.hadGps = hasGps;
    const at = isExact ? iphone.at : iphone.at + 70;
    const isNew = iphone.request !== phone.request;
    iphone.request = phone.request;
    if (!isNew && iphone.last !== null && Math.abs(at - iphone.last) < distanceInterval) continue;
    iphone.last = at;
    // Wi-Fi can seem to be as exact as GPS.
    const coords = { latitude: 48 + at / 111195, longitude: 9, accuracy: isExact ? 5 : 30, speed, altitude: 500 };
    iphone.waiting.push({ timestamp: Date.now(), coords });
    if (phone.app.currentState !== 'active' && Date.now() - iphone.handed < deferredUpdatesInterval) continue;
    iphone.handed = Date.now();
    await phone.moved!({ data: { locations: iphone.waiting.splice(0) }, error: null });
  }
}
const metres = (p?: { lat: number } | null) => (p ? Math.round((p.lat - 48) * 111195) : null);
/** Starts a hike where that iPhone is. */
async function setOff(change: Partial<typeof iphone> = {}) {
  // Every test starts at the same time, so each hike is some hours later than the ones before.
  await vi.advanceTimersByTimeAsync(++hikes * 5 * 3_600_000);
  Object.assign(iphone, NEW_IPHONE, { handed: Date.now(), waiting: [], ...change });
  phone.level = 0.8;
  phone.answers = [{ after: 24 * 3_600_000, accuracy: 5 }];
  await startHike();
  await seconds(3, 0);
  return store.activeHike()!.id;
}
let hikes = 0;
/** Where the points of the track are, and the largest step between two of them. */
const trackOf = (id: string) => store.hikePoints(id).map((p) => metres(p)!);
const largestStep = (track: number[]) => Math.max(...track.slice(1).map((m, i) => Math.abs(m - track[i])));

test('whoever opens the app sees where they are, without walking first', async () => {
  const id = await setOff();
  expect(metres(store.hikePoints(id)[0])).toBe(0);
  phone.goes('background');
  await seconds(100, 2);
  // Standing still at 200 m. The points since the last batch are still in the phone.
  await seconds(20, 0);
  expect(metres(store.hikePoints(id).at(-1))).toBeLessThan(150);
  expect(getMap().here).toBeNull();

  phone.goes('active');
  await seconds(2, 0);
  expect(metres(getMap().here)).toBe(200);
  expect(metres(store.hikePoints(id).at(-1))).toBeGreaterThan(190);
  // The position comes every second now, but the track only grows by walking.
  const count = store.hikePoints(id).length;
  await seconds(60, 0);
  expect(store.hikePoints(id).length).toBe(count);
  await seconds(25, 2);
  expect(store.hikePoints(id).length - count).toBe(5);

  phone.goes('background');
  await vi.advanceTimersByTimeAsync(0);
  expect(getMap().here).toBeNull();
  expect(phone.request).toMatchObject({ accuracy: 4, distanceInterval: 10, deferredUpdatesInterval: 120_000 });
  phone.goes('active');
});

test('GPS is off while the person stands still, and the way on is in the track from the first steps', async () => {
  const id = await setOff();
  phone.goes('background');
  await seconds(100, 1.2);
  const before = trackOf(id).length;
  iphone.gps = 0;
  await seconds(60, 0);
  expect(phone.request).toMatchObject({ accuracy: 3, distanceInterval: 30 });
  expect(phone.resting).toBe(true);
  expect(iphone.gps).toBeLessThan(45);
  // The points since the last batch came when the rest began.
  expect(trackOf(id).length).toBeGreaterThan(before + 5);
  expect(trackOf(id).at(-1)).toBeGreaterThan(108);
  const resting = trackOf(id);
  iphone.gps = 0;
  await seconds(39 * 60, 0);
  expect(iphone.gps).toBeLessThan(39 * 4);
  expect(trackOf(id)).toEqual(resting);

  await seconds(200, 1.2);
  expect(phone.request).toMatchObject({ accuracy: 4, distanceInterval: 10, deferredUpdatesInterval: 120_000 });
  expect(phone.resting).toBe(false);
  phone.goes('active');
  await seconds(2, 0);
  expect(largestStep(trackOf(id))).toBeLessThanOrEqual(25);
  expect(trackOf(id).at(-1)).toBeGreaterThan(345);
});

test('short stops do not switch GPS off', async () => {
  const id = await setOff();
  phone.goes('background');
  for (let i = 0; i < 5; i++) {
    await seconds(60, 1.2);
    await seconds(25, 0);
    expect(phone.request.accuracy).toBe(4);
  }
  // Here GPS goes off when the person has just walked on. It is on again before anything is missing.
  await seconds(60, 1.2);
  await seconds(35, 0);
  await seconds(5, 1.2);
  expect(phone.request.accuracy).toBe(3);
  await seconds(150, 1.2);
  phone.goes('active');
  await seconds(1, 0);
  expect(largestStep(trackOf(id))).toBeLessThanOrEqual(15);
});

test('without the motion sensor, GPS stays on and the track is exact', async () => {
  const id = await setOff({ misses: ['walks', 'stands'] });
  phone.goes('background');
  await seconds(100, 2);
  await seconds(40 * 60, 0);
  expect(phone.request.accuracy).toBe(4);
  await seconds(150, 2);
  phone.goes('active');
  await seconds(2, 0);
  expect(largestStep(trackOf(id))).toBeLessThanOrEqual(12);
  expect(trackOf(id).at(-1)).toBeGreaterThan(490);
});

test('GPS notices what the motion sensor misses, and does not rely on it forever', async () => {
  const id = await setOff({ misses: ['walks'] });
  phone.goes('background');
  const walkAndRest = async () => {
    await seconds(300, 1.2);
    // The sensor only says something new after it noticed something else.
    phone.feel('walks');
    await seconds(10 * 60, 0);
  };
  await walkAndRest();
  expect(phone.request.accuracy).toBe(3);
  await walkAndRest();
  expect(phone.request.accuracy).toBe(3);
  const step = largestStep(trackOf(id));
  expect(step).toBeGreaterThan(30);
  expect(step).toBeLessThan(100);
  await walkAndRest();
  expect(phone.request.accuracy).toBe(4); // It was wrong twice.
  const before = trackOf(id).length;
  await seconds(300, 1.2);
  expect(largestStep(trackOf(id).slice(before))).toBeLessThanOrEqual(12);
  expect(store.powerLog(id).map((e) => e.event).filter(Boolean)).toEqual(['start', 'missed', 'missed']);
  phone.goes('active');
});

test('a cable car is no rest, although nobody moves in it', async () => {
  const id = await setOff();
  phone.goes('background');
  await seconds(60, 1.2);
  iphone.gps = 0;
  await seconds(600, 5, true);
  expect(iphone.gps).toBe(600);
  await seconds(150, 1.2);
  expect(largestStep(trackOf(id))).toBeLessThanOrEqual(15); // 5 m in a second.
  // It is one again at the next bench.
  await seconds(90, 0);
  expect(phone.request.accuracy).toBe(3);
  phone.goes('active');
});

test('under a roof, GPS looks rarely, and rough positions do not get into the track', async () => {
  const id = await setOff();
  phone.goes('background');
  await seconds(200, 1.2);
  await seconds(20, 0);
  iphone.roof = true;
  await seconds(60, 0);
  const track = trackOf(id);
  iphone.gps = 0;
  await seconds(60 * 60, 0);
  expect(iphone.gps).toBeLessThan(13 * 20);
  expect(trackOf(id)).toEqual(track);
  iphone.roof = false;
  await seconds(150, 1.2);
  phone.goes('active');
  await seconds(1, 0);
  expect(largestStep(trackOf(id))).toBeLessThanOrEqual(25);
  phone.goes('active');
});

test('some steps during a rest do not end it for long, and one wrong position does not end it at all', async () => {
  const id = await setOff();
  phone.goes('background');
  await seconds(200, 1.2);
  await seconds(60, 0);
  expect(phone.request.accuracy).toBe(3);
  phone.feel('steps');
  await seconds(1, 0);
  expect(phone.request.accuracy).toBe(4);
  await seconds(45, 0);
  expect(phone.request.accuracy).toBe(3);
  const track = trackOf(id);

  // The next look: GPS is 60 m off at first.
  await seconds(50, 0);
  while (phone.request.accuracy === 3) await seconds(1, 0);
  const at = iphone.at;
  iphone.at += 60;
  await seconds(2, 0);
  expect(phone.request.accuracy).toBe(4);
  iphone.at = at;
  await seconds(3, 0);
  expect(phone.request.accuracy).toBe(3);
  expect(trackOf(id)).toEqual(track);
  phone.goes('active');
});

test('GPS that is wrong for some minutes does not end a rest for long', async () => {
  const id = await setOff();
  phone.goes('background');
  await seconds(200, 1.2);
  await seconds(120, 0);
  iphone.gps = 0;
  for (let i = 0; i < 4; i++) {
    iphone.at += 45;
    await seconds(150, 0);
    iphone.at -= 45;
    await seconds(150, 0);
  }
  expect(phone.request.accuracy).toBe(3);
  expect(iphone.gps).toBeLessThan(0.4 * 4 * 300);
  await seconds(150, 1.2);
  phone.goes('active');
  await seconds(1, 0);
  expect(trackOf(id).at(-1)).toBeGreaterThan(410);
  phone.goes('active');
});

test('rests can be turned off, and there are none in Saver', async () => {
  store.setSetting('restSaver', 'off');
  await setOff();
  phone.goes('background');
  await seconds(100, 1.2);
  await seconds(300, 0);
  expect(phone.request.accuracy).toBe(4);
  store.setSetting('restSaver', 'on');

  await seconds(30, 1.2);
  await seconds(60, 0);
  expect(phone.request.accuracy).toBe(3);
  expect(phone.resting).toBe(true);
  // The battery is low by the time of the next look.
  phone.level = 0.15;
  await seconds(70, 0);
  expect(phone.request).toMatchObject({ accuracy: 3, deferredUpdatesInterval: 300_000 });
  expect(phone.resting).toBe(false);
  phone.goes('active');
});

test('with the app open, positions are exact, also with a low battery or during a rest', async () => {
  const at = (north: number, accuracy: number, ago = 0) => ({
    timestamp: Date.now() - ago, coords: { latitude: 47 + north / 111195, longitude: 9, accuracy, speed: 1, altitude: 500 },
  });
  const hand = (...locations: unknown[]) => phone.moved!({ data: { locations }, error: null });
  phone.level = 0.15;
  phone.answers = [{ after: 24 * 3_600_000, accuracy: 5 }];
  await vi.advanceTimersByTimeAsync(++hikes * 5 * 3_600_000);
  await startHike();
  const { id } = store.activeHike()!;
  await hand(at(0, 5));
  phone.goes('background');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(phone.request).toMatchObject({ accuracy: 3, distanceInterval: 30 });
  phone.goes('active');
  await vi.advanceTimersByTimeAsync(1000);
  expect(phone.request.accuracy).toBe(4);
  expect(phone.request.distanceInterval).toBeUndefined();
  // The first is from before, when it could be rough. Its height is worth nothing then.
  await hand(at(50, 90, 20_000), at(62, 90), at(75, 5));
  expect(store.hikePoints(id).map((p) => [Math.round((p.lat - 47) * 111195), p.ele])).toEqual([[0, 500], [50, null], [75, 500]]);

  phone.level = 0.8;
  await vi.advanceTimersByTimeAsync(10_000);
  await hand(at(90, 5));
  phone.goes('background');
  phone.feel('stands');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(phone.request.accuracy).toBe(3); // It rests.
  phone.goes('active');
  await vi.advanceTimersByTimeAsync(1000);
  expect(phone.request.accuracy).toBe(4);
  await hand(at(105, 5));
  expect(store.hikePoints(id)).toHaveLength(5); // The first steps after it are in the track.
  phone.goes('background');
  await vi.advanceTimersByTimeAsync(0);
  expect(phone.request.accuracy).toBe(3); // The sensor does not say that the rest is over.
  phone.goes('active');
});

test('on a bike, GPS stays on at every stop, and the points are further apart', async () => {
  store.setSetting('sport', 'ride');
  const id = await setOff();
  expect(store.getHike(id)).toMatchObject({ sport: 'ride', name: expect.stringMatching(/^\d{8}_Ride$/) });
  phone.goes('background');
  await seconds(120, 7, true);
  expect(phone.request).toMatchObject({ accuracy: 4, distanceInterval: 20, deferredUpdatesInterval: 120_000 });
  const before = iphone.gps;
  await seconds(300, 0);
  expect(iphone.gps - before).toBe(300);
  await seconds(240, 7, true);
  const track = trackOf(id);
  expect(largestStep(track)).toBeLessThan(30);
  expect(track.at(-1)).toBeGreaterThan(7 * 240);
  phone.goes('active');
});

test('a wrong turn is noticed sooner by those who are faster', async () => {
  phone.follows = true;
  store.setSetting('sport', 'hike');
  await setOff();
  phone.goes('background');
  await seconds(20, 1);
  expect(phone.request.deferredUpdatesInterval).toBe(60_000);
  await changeSport('run');
  expect(phone.request).toMatchObject({ distanceInterval: 10, deferredUpdatesInterval: 30_000 });
  await changeSport('ride');
  expect(phone.request).toMatchObject({ distanceInterval: 20, deferredUpdatesInterval: 15_000 });
  phone.goes('active');
  phone.follows = false;
});

test('the circle starts the sport from the last time, also after a change on the way', async () => {
  const id = await setOff();
  await changeSport('run');
  expect(store.getHike(id)).toMatchObject({ sport: 'run', status: 'recording', name: expect.stringMatching(/_Run$/) });
  await Promise.all([finishHike(id), vi.advanceTimersByTimeAsync(5000)]);
  expect(lastSport()).toBe('run');
  expect(store.getHike(await setOff())!.sport).toBe('run');
  // A rest is possible again after a ride became a hike.
  await changeSport('ride');
  await changeSport('hike');
  phone.goes('background');
  await seconds(60, 1);
  await seconds(120, 0);
  expect(phone.request.accuracy).toBe(3);
  phone.goes('active');
});
