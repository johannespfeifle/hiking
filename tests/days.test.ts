import { expect, test } from 'vitest';
import { createStore, migrate } from '../src/data/store';
import { dayPoints, heldPoint, keepHeights, measure, movePoint, splitDays, tap, toggleOvernight, undo } from '../src/lib/days';
import type { LngLat, Route } from '../src/lib/types';
import { openTestDb } from './helpers';

const p = (lat: number, ele: number | null = 0) => ({ lat, lng: 11, ele });

test('days share their overnight stop, and stops at either end do not cut', () => {
  expect(splitDays(['a', 'b', 'c', 'd'], [2, 1])).toEqual([['a', 'b'], ['b', 'c'], ['c', 'd']]);
  expect(splitDays(['a', 'b'], [0, 1])).toEqual([['a', 'b']]);
  expect(splitDays([], [])).toEqual([[]]);
});

test('measures each day, and the total is their sum', () => {
  const days = [[p(47, 500), p(47.01, 900)], [p(47.01, 900), p(47.02, 700), p(47.03, 800)]];
  const m = measure(days);
  expect(m.points).toHaveLength(4);
  // The lowest point is 1 m higher, because the heights are averaged over 30 m of the way.
  expect(m.days.map((d) => [d.end, Math.round(d.distance), Math.round(d.ascent!), Math.round(d.descent!)])).toEqual([
    [1, 1112, 400, 0], [3, 2224, 99, 199],
  ]);
  expect([Math.round(m.distance), Math.round(m.ascent!), Math.round(m.descent!)]).toEqual([3336, 499, 199]);
  expect(dayPoints(m.points, m.days)).toEqual(days);
  expect(measure([days[0], [p(47.01, null), p(47.02, null)]]).ascent).toBeNull();
});

test('saving an unchanged route offline keeps its heights, a changed one has none', () => {
  const waypoints: LngLat[] = [[11, 47], [11, 47.01]];
  const saved: Route = { id: 'r', name: 'R', note: '', createdAt: 1, waypoints, overnight: [], ...measure([[p(47, 500), p(47.01, 900)]]) };
  const flat = measure([[p(47, null), p(47.01, null)]]);
  expect(keepHeights(flat, { waypoints, overnight: [] }, saved)).toMatchObject({ ascent: 400, points: saved.points });
  const longer = measure([[p(47, null), p(47.02, null)]]);
  expect(keepHeights(longer, { waypoints, overnight: [] }, saved)).toBe(longer);
  expect(keepHeights(flat, { waypoints: [[11, 47], [11.1, 47.01]], overnight: [] }, saved)).toBe(flat);
  expect(keepHeights(flat, { waypoints, overnight: [] }, null)).toBe(flat);
  const loaded = measure([[p(47, 510), p(47.01, 900)]]);
  expect(keepHeights(loaded, { waypoints, overnight: [] }, saved)).toBe(loaded);
});

test('tapping a point toggles a night, tapping elsewhere or on the start adds a point', () => {
  const waypoints: LngLat[] = [[11, 47], [11.01, 47], [11.02, 47]];
  const plan = { waypoints, overnight: [] };
  const night = tap(plan, [11.0101, 47], 13);
  expect(night).toEqual({ waypoints, overnight: [1] });
  expect(night.waypoints).toBe(waypoints); // same list, so no new routing request
  expect(tap(night, [11.0101, 47], 13).overnight).toEqual([]);
  expect(tap(plan, [11, 47], 13).waypoints).toHaveLength(4);
  expect(tap(plan, [11.0101, 47], 18).waypoints).toHaveLength(4); // zoomed in, this is far away
});

test('undo removes the end of a day before its point', () => {
  const plan = toggleOvernight({ waypoints: [[1, 1], [2, 2], [3, 3]], overnight: [1] }, 2);
  const one = undo(plan);
  expect(one).toEqual({ waypoints: plan.waypoints, overnight: [1] });
  expect(undo(one)).toEqual({ waypoints: [[1, 1], [2, 2]], overnight: [1] });
});

test('a moved point keeps its night, and a loop stays closed', () => {
  const plan = { waypoints: [[1, 1], [2, 2], [3, 3], [1, 1]] as LngLat[], overnight: [1] };
  expect(movePoint(plan, 1, [2.5, 2])).toMatchObject({ waypoints: [[1, 1], [2.5, 2], [3, 3], [1, 1]], overnight: [1] });
  expect(movePoint(plan, 0, [0, 1]).waypoints).toEqual([[0, 1], [2, 2], [3, 3], [0, 1]]);
  expect(movePoint(plan, 9, [0, 1])).toBe(plan);
});

test('the start can be moved too, though a tap on it closes a loop', () => {
  const plan = { waypoints: [[11, 47], [11.01, 47]] as LngLat[], overnight: [] };
  expect(heldPoint(plan, [11.0001, 47], 13)).toBe(0);
  expect(heldPoint(plan, [11.0101, 47], 13)).toBe(1);
  expect(heldPoint(plan, [11.005, 47], 13)).toBe(-1);
});

test('undo takes a move back when it was the last step', () => {
  const plan = { waypoints: [[11, 47], [11.01, 47], [11.02, 47]] as LngLat[], overnight: [] };
  const twice = movePoint(movePoint(plan, 1, [11.01, 47.01]), 1, [11.01, 47.02]);
  expect(undo(twice).waypoints[1]).toEqual([11.01, 47.01]);
  expect(undo(undo(twice))).toEqual(plan);
  expect(undo(undo(undo(twice))).waypoints).toHaveLength(2);
  // The screen puts the result over the old plan.
  expect({ ...twice, ...undo(undo(twice)) }.before).toBeUndefined();

  const longer = tap(movePoint(plan, 0, [11, 47.01]), [11.03, 47], 13);
  expect(longer.waypoints).toHaveLength(4);
  expect(undo(longer).waypoints).toEqual([[11, 47.01], [11.01, 47], [11.02, 47]]);
  expect(undo(undo(longer)).waypoints).toEqual(plan.waypoints);
});

test('routes from the first version keep working', () => {
  const db = openTestDb();
  migrate(db);
  const store = createStore(db, () => 'new');
  db.runSync(
    `INSERT INTO routes (id, name, note, points, distance, ascent, descent, createdAt)
     VALUES ('old', 'Old', '', '[{"lat":1,"lng":1,"ele":null},{"lat":2,"lng":1,"ele":null}]', 9, 1, 2, 3)`,
    [],
  );
  expect(store.getRoute('old')).toMatchObject({
    overnight: [], days: [{ end: 1, distance: 9, ascent: 1, descent: 2 }],
  });
  expect(store.routeList()).toEqual([{ id: 'old', name: 'Old', days: [], distance: 9, ascent: 1, descent: 2, sport: null, updatedAt: 0 }]);
});
