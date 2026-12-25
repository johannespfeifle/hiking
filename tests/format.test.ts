import { expect, test } from 'vitest';
import { formatSpeed, walkedText } from '../src/lib/format';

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
