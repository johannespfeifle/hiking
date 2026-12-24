import { beforeEach, expect, test, vi } from 'vitest';
import { acceptFix } from '../src/lib/geo';
import { testStore } from './helpers';

const sent: string[] = [];
let store: ReturnType<typeof testStore>;
vi.mock('../src/data', () => ({ get store() { return store; } }));
vi.mock('../src/services/notify', () => ({ notify: async (title: string) => void sent.push(title) }));

const m = 1 / 111195; // one metre in degrees of latitude
const fix = (north: number, east: number, t: number) => ({
  lat: 47 + north * m, lng: 8 + (east * m) / Math.cos((47 * Math.PI) / 180), ele: 500, accuracy: 8, t: t * 1000,
});
/** A fresh start of the app: everything in memory is gone, the database stays. */
const restart = () => {
  vi.resetModules();
  return import('../src/services/navigation');
};
const receive = (app: Awaited<ReturnType<typeof restart>>, fixes: ReturnType<typeof fix>[]) => {
  app.followFixes(fixes);
  store.addFixes(fixes, acceptFix);
};

beforeEach(() => {
  sent.length = 0;
  store = testStore();
});

const outAndBack = () =>
  store.saveRoute({
    name: 'R', note: '', waypoints: null, overnight: [], distance: 2000, ascent: 0, descent: 0,
    days: [{ end: 2, distance: 2000, ascent: 0, descent: 0 }], points: [fix(0, 0, 0), fix(1000, 0, 0), fix(0, 1, 0)],
  });

test('a restart on the way keeps the place on the route', async () => {
  let app = await restart();
  app.setNavigation({ type: 'route', id: outAndBack(), day: null, reverse: false });
  store.startHike('H', 0);
  receive(app, [0, 300, 600, 900, 1000].map((n, i) => fix(n, 0, i * 300)));
  receive(app, [fix(700, 1, 1500)]);
  expect(app.getNavigation()!.state.progress).toBeCloseTo(1300, -1);
  app = await restart();
  expect(app.getNavigation()!.state.progress).toBeCloseTo(1300, -1); // not 700, on the way out
});

test('someone who is off the route when the app restarts is alerted again', async () => {
  let app = await restart();
  app.setNavigation({ type: 'route', id: outAndBack(), day: null, reverse: false });
  store.startHike('H', 0);
  receive(app, [fix(0, 0, 0), fix(100, 0, 100), fix(100, 70, 200), fix(100, 90, 300), fix(100, 110, 400)]);
  expect(sent).toEqual(['You left the route']);
  app = await restart();
  expect(app.getNavigation()!.state.off).toBe(true); // so the screen does not say "On the route"
  receive(app, [fix(100, 130, 500), fix(100, 150, 600)]);
  expect(sent).toEqual(['You left the route', 'You left the route']);
  receive(app, [fix(100, 10, 700)]);
  expect(sent.at(-1)).toBe('Back on the route');
});

test('what was walked before the start of the route does not count', async () => {
  const app = await restart();
  const hike = store.startHike('H', 0);
  store.addFixes([fix(0, 0, 0), fix(500, 0, 400), fix(1000, 0, 800)], acceptFix);
  app.setNavigation({ type: 'back', id: hike, until: store.hikePoints(hike).at(-1)!.id });
  expect((await restart()).getNavigation()!.state).toMatchObject({ progress: 0, joined: false, arrived: false });
});
