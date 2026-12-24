import { afterEach, beforeEach, expect, test, vi } from 'vitest';

/** What the phone answers: after how many milliseconds, how exactly, and how old the position is. */
type Answer = { after: number; accuracy: number; age?: number };
const phone = vi.hoisted(() => ({ answers: [] as Answer[], asked: 0 }));

vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: { currentState: 'active' } }));
vi.mock('expo-battery', () => ({ isLowPowerModeEnabledAsync: async () => false, getBatteryLevelAsync: async () => 0.8 }));
vi.mock('expo-task-manager', () => ({ defineTask: () => {} }));
vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, High: 4, Highest: 5 },
  ActivityType: { Fitness: 3 },
  hasServicesEnabledAsync: async () => true,
  requestForegroundPermissionsAsync: async () => ({ granted: true }),
  // Someone who stands still gets no updates, because those only come after some metres.
  startLocationUpdatesAsync: async () => {},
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
vi.mock('../src/services/backgroundSession', () => ({ startSession: async () => {}, stopSession: async () => {} }));
vi.mock('../src/services/seaLevel', () => ({ toSeaLevel: async (at: unknown[]) => at.map(() => 500) }));
vi.mock('../src/services/navigation', () => ({ getNavigation: () => null, setNavigation: () => {}, followFixes: () => {} }));
vi.mock('../src/data', async () => ({ store: (await import('./helpers')).testStore() }));

const { store } = await import('../src/data');
const { finishHike, pauseHike, resumeHike, startHike } = await import('../src/services/recording');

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
