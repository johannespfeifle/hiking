import { beforeEach, expect, test, vi } from 'vitest';

const phone = vi.hoisted(() => ({ listeners: new Set<(state: string) => unknown>(), rests: [] as boolean[], missed: false, saving: false }));
vi.mock('react-native', () => ({
  AppState: {
    addEventListener: (_: string, l: (state: string) => unknown) => {
      phone.listeners.add(l);
      return { remove: () => phone.listeners.delete(l) };
    },
  },
}));
vi.mock('../src/services/gps', () => ({
  restMap: async (rests: boolean) => {
    phone.rests.push(rests);
    return !rests && phone.missed;
  },
}));
vi.mock('../src/services/offlineMaps', () => ({ isSaving: () => phone.saving }));
const { restInPocket } = await import('../src/services/useMapRest');

const goes = (state: string) => Promise.all([...phone.listeners].map((l) => l(state)));
beforeEach(() => void Object.assign(phone, { rests: [], missed: false, saving: false }));

test('the map rests in the pocket, and there is only a new one if it missed something', async () => {
  let maps = 0;
  const stop = restInPocket(() => maps++);
  await goes('inactive'); // Only covered by a message.
  await goes('active');
  await goes('background');
  await goes('active');
  expect(phone.rests).toEqual([false, true, false]);
  expect(maps).toBe(0);
  phone.missed = true;
  await goes('background');
  expect(maps).toBe(0);
  await goes('active');
  expect(maps).toBe(1);
  stop();
  expect(phone.listeners.size).toBe(0);
  expect(phone.rests.at(-1)).toBe(false);
});

test('a map that is being saved goes on in the pocket', async () => {
  phone.saving = true;
  const stop = restInPocket(() => {});
  await goes('background');
  expect(phone.rests).toEqual([]);
  stop();
});
