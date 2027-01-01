import { expect, test } from 'vitest';
import { formatPace, formatSpeed, hikeText, paceText, pausedMs, routeText, speedText, totalMs, walkedText } from '../src/lib/format';
import { tripName } from '../src/lib/routeNames';

const MIN = 60_000;

test('the banner of a recording', () => {
  const done = { time: 72 * MIN, distance: 1240, up: 119.6 };
  expect(walkedText(done, null)).toEqual(['1 h 12', '1.24 km', '↑ 120 m']);
  expect(walkedText(done, { time: 176 * MIN, distance: 6040, up: 592 })).toEqual(['1:12/2:56', '1.2/6.0 km', '↑ 120/592 m']);
  // Some imported routes have no heights.
  expect(walkedText({ ...done, up: null }, { time: 176 * MIN, distance: 6040, up: null })[2]).toBe('↑ –');
});

test('average speed', () => {
  expect(formatSpeed(3400, 60 * MIN)).toBe('3.4 km/h');
  expect(formatSpeed(20, 30 * MIN)).toBe('–');
  expect(formatSpeed(200, 0)).toBe('–');
});

test('the pace is in minutes for a kilometre', () => {
  expect(formatPace(1000, 5 * MIN + 30_000)).toBe('5:30 /km');
  expect(formatPace(13_440, 242 * MIN)).toBe('18:00 /km');
  expect(formatPace(10_000, 60 * MIN - 1)).toBe('6:00 /km');
  expect(formatPace(20, 30 * MIN)).toBe('–');
});

test('the time of a finished hike has all breaks in it', () => {
  const hike = { name: 'Lake', startedAt: 1000, endedAt: 1000 + 319 * MIN, distance: 13_440, ascent: 397 };
  expect(totalMs(hike)).toBe(319 * MIN);
  expect(hikeText(hike)).toMatch(/13\.4 km, 397 m up, 5 h 19$/);
  expect(totalMs({ startedAt: 1000, endedAt: null })).toBe(0);
  // 2 h 06, 2 h 05 moving: 1 minute, also if it was only half of one.
  expect(pausedMs(126 * MIN, 126 * MIN - 30_000)).toBe(MIN);
  expect(pausedMs(10 * MIN, 11 * MIN)).toBe(0);
});

test('the list says what is no hike, and a crawl has no pace', () => {
  const h = { name: 'Lake', startedAt: 0, endedAt: 30 * MIN, distance: 9000, ascent: 80 };
  expect(hikeText({ ...h, sport: 'ride' })).toMatch(/^Ride, .*9\.0 km, 80 m up, 30 min$/);
  expect(hikeText({ ...h, sport: null })).not.toMatch(/Hike|Ride/);
  // Twice the same day would only take room.
  expect(hikeText({ ...h, name: tripName(0, 'Lake', null) })).toBe('9.0 km, 80 m up, 30 min');
  expect(paceText(3)).toBe('5:33 /km');
  expect(paceText(0.1)).toBe('–');
  expect(speedText(7)).toBe('25.2 km/h');
});

test('a route of several days says how many instead of the hours', () => {
  const r = { distance: 21_800, ascent: 1211, descent: 1000, days: [] };
  expect(routeText(r)).toMatch(/^21\.8 km, 1211 m up, \d+ h \d\d$/);
  const day = { end: 1, distance: 0, ascent: 0, descent: 0 };
  expect(routeText({ ...r, days: [day, day] })).toBe('21.8 km, 1211 m up, 2 days');
  // 21.8 km at 6.5 minutes, and the same for 100 m up.
  expect(routeText({ ...r, sport: 'run' })).toMatch(/^Run, 21\.8 km, 1211 m up, 3 h 4\d$/);
});
