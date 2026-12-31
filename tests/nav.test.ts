import { describe, expect, test } from 'vitest';
import { advance, ahead, compass, nextBend, paceOf, placesAhead, placesNear, planFromHere, prepareLine, sideOf, START, timeLeft, type NavEvent } from '../src/lib/nav';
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
  expect(rest.up).toBeCloseTo(50, -0.5);
  expect(rest.down).toBeCloseTo(50, -0.5);
  expect(prepareLine([at(0, 0, null), at(9, 0)]).up).toBeNull();
});

test('one bad position raises no alarm, a real detour does, once', () => {
  expect(walk(straight, [[100, 0], [120, 90], [140, 0]]).events).toEqual([]);
  const { state, events } = walk(straight, [[100, 0], [100, 55], [100, 80], [100, 105], [100, 130], [100, 155]]);
  expect(events).toEqual(['off']);
  expect(state.offset).toBeCloseTo(155, 0);
  expect(compass(state.back)).toBe('west');
  expect(state.progress).toBeCloseTo(100, 0);
  expect(walk(straight, [[100, 0], [100, 60], [100, 90], [100, 130], [110, 40], [120, 10]]).events).toEqual(['off', 'back']);
});

test('a table 80 m beside the route is no wrong turn', () => {
  expect(walk(straight, [[100, 0], [100, 40], [100, 60], [100, 80], [105, 82], [98, 79], [100, 81], [102, 60], [100, 20]]).events).toEqual([]);
});

test('rough positions raise no alarm, and do not end one', () => {
  // What a phone without GPS says while the person is on the path the whole time.
  const rough: [number, number][] = [[100, 0], [150, 180], [220, 210], [260, 160], [330, 240], [400, 190], [470, 0]];
  expect(walk(straight, rough, 90).events).toEqual([]);
  expect(walk(straight, rough.map(([n, e]) => [n, e * 2]), 90).events).toEqual(['off', 'back']);
  let { state } = walk(straight, [[100, 0], [100, 60], [100, 100], [100, 140]]);
  state = advance(straight, state, { ...at(100, 130), accuracy: 100 }).state;
  expect(state.off).toBe(true);
});

test('says on which side the route is', () => {
  const side = (spots: [number, number][]) => sideOf(walk(straight, spots).state, at(...spots.at(-1)!));
  expect(side([[100, 0], [100, 60], [100, 100], [100, 140]])).toBe('behind you'); // Straight away from it.
  expect(side([[100, 0], [130, 60], [200, 70], [300, 80]])).toBe('to your left'); // To the north, east of it.
  expect(side([[100, 0], [130, -60], [200, -70], [300, -80]])).toBe('to your right');
  expect(sideOf(START, at(0, 0))).toBe('to the north');
});

test('no alarm where a plan only has a straight line', () => {
  const way = { ground: 'path', type: 'trail' } as const;
  const points = [at(0, 0), { ...at(500, 0), way }, at(1500, 0), { ...at(2000, 0), way }];
  const spots: [number, number][] = [[400, 0], [600, 90], [800, 200], [1000, 250], [1200, 200], [1400, 90], [1600, 0]];
  expect(walk(prepareLine(points, true), spots).events).toEqual([]);
  expect(walk(prepareLine(points), spots).events).toEqual(['off', 'back']); // A file from elsewhere: every line is meant.
  expect(walk(prepareLine(points, true), [[100, 0], [200, 60], [230, 100], [260, 160]]).events).toEqual(['off']);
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
  expect(all).toMatchObject({ events: [], state: { arrived: true } });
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
  expect(timeLeft(line, 0, 1)).toBeCloseTo(130 * 60_000, -4);
  // Slower than expected, so the second half takes as long as the first.
  expect(timeLeft(line, 5000, paceOf({ distance: 5000, ascent: 0, descent: 0, movingMs: 1.5 * 3600000 }))).toBeCloseTo(1.5 * 3600000, -4);
});

test('places on the way', () => {
  const places = [{ n: 'behind', ...at(100, 0) }, { n: 'hut', ...at(800, 100) }, { n: 'soon', ...at(500, 9) }, { n: 'far', ...at(800, 400) }];
  expect(placesAhead(straight, 300, places).map((p) => p.place.n)).toEqual(['soon', 'hut']);
  // Only looking at the places next to the line gives the same answer everywhere.
  const near = placesNear(straight, places);
  expect(near.map((p) => p.n)).toEqual(['behind', 'hut', 'soon']);
  for (let d = 0; d <= 1000; d += 50) expect(placesAhead(straight, d, near)).toEqual(placesAhead(straight, d, places));
});

test('a way out and back passes a place twice', () => {
  // The way back is a few metres closer to the hut, which must not hide the way out.
  const line = prepareLine([at(0, 0), at(1000, 0), at(2000, 0), at(2000, 5), at(1000, 5), at(0, 5)]);
  const hut = [at(500, 60)];
  const next = (progress: number) => placesAhead(line, progress, hut).map((p) => p.distance);
  const about = (d: number) => [expect.closeTo(d, 0)];
  expect(next(0)).toEqual(about(500));
  expect(next(400)).toEqual(about(100));
  expect(next(510)).toEqual([]); // right behind it
  expect(next(700)).toEqual(about(2805)); // passed, and to be passed again on the way back
  expect(next(3000)).toEqual(about(505));
  expect(next(3700)).toEqual([]);
  // Several bends below a hut: the closest one counts, not the first one within reach.
  const zigzag = prepareLine([at(0, 0), at(0, 300), at(60, 0), at(120, 300), at(180, 0)]);
  const [top] = placesAhead(zigzag, 0, [at(180, 10)]);
  expect(top.distance).toBeGreaterThan(zigzag.at.at(-1)! - 20);
});

test('sunset', () => {
  // Bern: 21 June 21:29 and 21 December 16:43 local time.
  const near = (t: number | null, iso: string) => expect(Math.abs(t! - Date.parse(iso))).toBeLessThan(4 * 60000);
  near(sunset(Date.parse('2026-06-21T10:00:00Z'), 46.95, 7.45), '2026-06-21T19:29:00Z');
  near(sunset(Date.parse('2026-12-21T10:00:00Z'), 46.95, 7.45), '2026-12-21T15:43:00Z');
  expect(sunset(Date.parse('2026-06-21T10:00:00Z'), 75, 20)).toBeNull();
});

test('unknown heights are skipped instead of hiding the climb', () => {
  const line = prepareLine([at(0, 0, null), at(100, 0, 500), at(200, 0, null), at(300, 0, 600), at(400, 0, null)]);
  expect(ahead(line, 0)).toMatchObject({ up: 100, down: 0 });
});

describe('changing the route on the way', () => {
  const spot = (north: number, east = 0): [number, number] => [at(north, east).lng, at(north, east).lat];
  const line = prepareLine([at(0, 0), at(500, 0), at(1000, 0), at(1500, 0)]);
  const plan = { waypoints: [spot(0), spot(1000), spot(1500)], overnight: [1] };
  const after = (spots: [number, number][], here: [number, number], day: number | null = null, of = line) =>
    planFromHere(plan, of, walk(of, spots).state, day, here);

  test('where the person is now comes between what was passed and the rest', () => {
    expect(after([[0, 0], [600, 0]], spot(600, 20))).toEqual({ waypoints: [spot(0), spot(600, 20), spot(1000), spot(1500)], overnight: [2] });
    expect(after([[0, 0], [400, 0], [800, 0], [1200, 0]], spot(1200))).toEqual({ waypoints: [spot(0), spot(1000), spot(1200), spot(1500)], overnight: [1] });
  });
  test('right next to a point, no other one is needed', () => {
    expect(after([[0, 0], [400, 0], [800, 0], [1000, 0]], spot(1010))).toEqual(plan);
  });
  test('before the route is reached, it begins here', () => {
    expect(after([[-900, 0]], spot(-900)).waypoints[0]).toEqual(spot(-900));
    expect(after([[-900, 0]], spot(-900)).overnight).toEqual([2]);
  });
  test('the day that is walked gets the point, not the one before or after it', () => {
    const second = prepareLine([at(1000, 0), at(1500, 0)]);
    expect(after([[1000, 0], [1200, 0]], spot(1200), 1, second).waypoints).toEqual([spot(0), spot(1000), spot(1200), spot(1500)]);
    expect(after([[1000, 300]], spot(1000, 300), 1, second)).toEqual(plan);
    const first = prepareLine([at(0, 0), at(1000, 0)]);
    expect(after([[0, 0], [400, 0], [800, 0], [1000, 0]], spot(1040), 0, first)).toEqual(plan);
  });
});

test('the time to the end fits the sport, and then the person', () => {
  const line = prepareLine(Array.from({ length: 21 }, (_, i) => ({ lat: 47 + (i * 500) / 111195, lng: 8, ele: null })));
  const minutes = (sport?: 'run' | 'ride', pace = 1) => Math.round(timeLeft(line, 0, pace, sport) / 60_000);
  expect([minutes(), minutes('run'), minutes('ride')]).toEqual([130, 65, 33]);
  // 5 km in 12 minutes on a bike.
  expect(minutes('ride', paceOf({ distance: 5000, ascent: 0, descent: 0, movingMs: 12 * 60_000 }, 'ride'))).toBe(24);
});
