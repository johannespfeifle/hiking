import { expect, test } from 'vitest';
import { advance, ahead, compass, nextBend, paceOf, placesAhead, prepareLine, START, timeLeft, type NavEvent } from '../src/lib/nav';
import { sunset } from '../src/lib/sun';

const m = 1 / 111195; // one metre in degrees of latitude
const at = (north: number, east: number, ele: number | null = 500) => ({
  lat: 47 + north * m, lng: 8 + (east * m) / Math.cos((47 * Math.PI) / 180), ele,
});
const walk = (line: ReturnType<typeof prepareLine>, spots: [number, number][], accuracy = 8) => {
  let state = START;
  const events: (NavEvent | null)[] = [];
  for (const [n, e] of spots) {
    const r = advance(line, state, { ...at(n, e), accuracy });
    state = r.state;
    if (r.event) events.push(r.event);
  }
  return { state, events };
};
const straight = prepareLine([at(0, 0, 500), at(500, 0, 600), at(1000, 0, 550)]);

test('measures what is left', () => {
  const { state } = walk(straight, [[0, 5], [100, 5], [250, -5]]);
  expect(state.progress).toBeCloseTo(250, 0);
  const rest = ahead(straight, state.progress);
  expect(rest.distance).toBeCloseTo(750, 0);
  expect(rest.up).toBeCloseTo(50, 0);
  expect(rest.down).toBeCloseTo(50, 0);
  expect(prepareLine([at(0, 0, null), at(9, 0)]).up).toBeNull();
});

test('one bad position raises no alarm, a real detour does, once', () => {
  expect(walk(straight, [[100, 0], [120, 90], [140, 0]]).events).toEqual([]);
  const { state, events } = walk(straight, [[100, 0], [100, 70], [100, 80], [100, 90], [100, 100], [100, 110]]);
  expect(events).toEqual(['off']);
  expect(compass(state.back)).toBe('west');
  expect(state.progress).toBeCloseTo(100, 0);
  expect(walk(straight, [[100, 0], [100, 70], [100, 80], [100, 90], [110, 40], [120, 10]]).events).toEqual(['off', 'back']);
  // With a poor signal, 90 m away can still mean on the path.
  expect(walk(straight, [[100, 0], [100, 90], [100, 90], [100, 90], [100, 90]], 80).events).toEqual([]);
});

test('no alarm on the way to the start', () => {
  expect(walk(straight, [[-900, 0], [-700, 0], [-500, 0], [-300, 0], [0, 0]]).events).toEqual([]);
});

test('out and back on the same path keeps its direction, and arrives only at the end', () => {
  const line = prepareLine([at(0, 0), at(1000, 0), at(0, 1)]);
  const out: [number, number][] = [[0, 0], [300, 0], [600, 0], [900, 0], [1000, 0]];
  const half = walk(line, out);
  expect(half.state.progress).toBeCloseTo(1000, -1);
  expect(half.events).toEqual([]);
  const all = walk(line, [...out, [700, 1], [400, 1], [200, 1], [10, 1]]);
  expect(all.events).toEqual(['arrived']);
});

test('a loop does not arrive at the start, and a shortcut is noticed', () => {
  const loop = prepareLine([at(0, 0), at(1000, 0), at(1000, 1000), at(0, 1000), at(0, 0)]);
  expect(walk(loop, [[0, 0], [50, 0]]).state).toMatchObject({ arrived: false });
  expect(walk(loop, [[0, 0], [50, 0], [0, 900]]).state.progress).toBeCloseTo(3100, -1);
});

test('bends', () => {
  const line = prepareLine([at(0, 0), at(300, 0), at(300, 300), at(600, 300), at(310, 305)]);
  expect(nextBend(line, 100)).toMatchObject({ text: 'right' });
  expect(nextBend(line, 100)!.distance).toBeCloseTo(200, 0);
  expect(nextBend(line, 310)!.text).toBe('left');
  expect(nextBend(line, 610)!.text).toBe('sharp right');
  expect(nextBend(line, 905)).toBeNull();
});

test('time left adapts to the person', () => {
  const line = prepareLine([at(0, 0), at(10_000, 0)]);
  expect(timeLeft(line, 0, 1)).toBeCloseTo(2.5 * 3600000, -4);
  expect(timeLeft(line, 5000, paceOf({ distance: 5000, ascent: 0, descent: 0, movingMs: 1.5 * 3600000 }))).toBeCloseTo(1.5 * 3600000, -4); // 20 % slower than expected
});

test('places on the way', () => {
  const places = [{ n: 'behind', ...at(100, 0) }, { n: 'hut', ...at(800, 100) }, { n: 'soon', ...at(500, 9) }, { n: 'far', ...at(800, 400) }];
  expect(placesAhead(straight, 300, places).map((p) => p.place.n)).toEqual(['soon', 'hut']);
});

test('sunset', () => {
  // Bern: 21 June 21:29 and 21 December 16:43 local time.
  const near = (t: number | null, iso: string) => expect(Math.abs(t! - Date.parse(iso))).toBeLessThan(4 * 60000);
  near(sunset(Date.parse('2026-06-21T10:00:00Z'), 46.95, 7.45), '2026-06-21T19:29:00Z');
  near(sunset(Date.parse('2026-12-21T10:00:00Z'), 46.95, 7.45), '2026-12-21T15:43:00Z');
  expect(sunset(Date.parse('2026-06-21T10:00:00Z'), 75, 20)).toBeNull();
});
