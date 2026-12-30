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

const route = (points: ReturnType<typeof fix>[], id?: string) =>
  store.saveRoute({
    ...(id && store.getRoute(id)), id, name: 'R', note: '', waypoints: points.map((p) => [p.lng, p.lat]), overnight: [], distance: 0, ascent: 0, descent: 0,
    days: [{ end: points.length - 1, distance: 0, ascent: 0, descent: 0 }], points,
  });

test('a route that is changed on the way is followed as it is now', async () => {
  let app = await restart();
  const id = route([fix(0, 0, 0), fix(1000, 0, 0)]);
  app.setNavigation({ type: 'route', id, day: null, reverse: false });
  store.startHike('H', 0);
  receive(app, [0, 100, 200, 300, 400].map((n, i) => fix(n, 0, i * 100)));
  const before = app.getNavigation();
  expect(app.getNavigation()).toBe(before);
  // From where the person is now, to the east instead of the north.
  route([fix(0, 0, 0), fix(400, 0, 0), fix(400, 2000, 0)], id);
  expect(app.getNavigation()).not.toBe(before);
  expect(app.getNavigation()!.state).toMatchObject({ joined: true, off: false });
  expect(app.getNavigation()!.state.progress).toBeCloseTo(400, -1); // What was walked still counts.
  receive(app, [100, 200, 300, 400].map((e, i) => fix(400, e, 500 + i * 100)));
  expect(sent).toEqual([]); // On the old route, this would be a wrong turn.
  expect(app.getNavigation()!.state.progress).toBeCloseTo(800, -1);
  app = await restart();
  expect(app.getNavigation()!.state.progress).toBeCloseTo(800, -1);
  receive(app, [fix(500, 400, 1000), fix(560, 400, 1100), fix(600, 400, 1200)]);
  expect(sent).toEqual(['You left the route']);
});

test('a new name does not start the route again, and a deleted route is still followed', async () => {
  const app = await restart();
  const id = route([fix(0, 0, 0), fix(1000, 0, 0)]);
  app.setNavigation({ type: 'route', id, day: null, reverse: false });
  expect(app.isFollowed(id)).toBe(false); // Nothing is recorded yet.
  store.startHike('H', 0);
  receive(app, [0, 100, 200].map((n, i) => fix(n, 0, i * 100)));
  store.saveRoute({ ...store.getRoute(id)!, name: 'New' });
  expect(app.getNavigation()).toMatchObject({ name: 'New' });
  expect(app.getNavigation()!.state.progress).toBeCloseTo(200, -1);
  expect(app.isFollowed(id)).toBe(true);
  expect(app.isFollowed('other')).toBe(false);
  store.deleteRoute(id);
  expect(app.getNavigation()!.state.progress).toBeCloseTo(200, -1);
});

test('a day that is gone from the changed route becomes the whole route', async () => {
  const app = await restart();
  const id = route([fix(0, 0, 0), fix(1000, 0, 0)]);
  app.setNavigation({ type: 'route', id, day: 1, reverse: false });
  expect(app.getNavigation()).toMatchObject({ name: 'R' });
});
