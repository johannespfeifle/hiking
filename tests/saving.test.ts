import { expect, test } from 'vitest';
import type { PowerEntry } from '../src/lib/batteryLog';
import { isOnTime, isTooFast, needsSaver, quietTime, walksOn, type Rest } from '../src/lib/saving';

test('the saver starts with a low battery or in Low Power Mode, and does not switch back and forth', () => {
  expect(needsSaver(false, 0.5, false)).toBe(false);
  expect(needsSaver(false, 0.5, true)).toBe(true);
  expect(needsSaver(false, 0.2, false)).toBe(true);
  expect(needsSaver(false, 0.22, false)).toBe(false);
  expect(needsSaver(true, 0.22, false)).toBe(true);
  expect(needsSaver(true, 0.4, false)).toBe(false);
  expect(needsSaver(false, null, false)).toBe(false);
});

test('half of the battery has to be enough for 8 hours', () => {
  const at = (minutes: number, level: number | null, charging = false) => ({ t: minutes * 60_000, level, charging }) as PowerEntry;
  // The first step says nothing, because nobody knows how long ago the one before was.
  expect(isTooFast([], 0)).toBe(false);
  expect(isTooFast([at(0, 0.95), at(5, 0.9)], 6 * 60_000)).toBe(false);
  // 5 % may take 48 minutes.
  const log = [at(0, 0.95), at(5, 0.9), at(45, 0.85), at(46, null)];
  expect(isTooFast(log, 50 * 60_000)).toBe(true);
  expect(isTooFast(log, 54 * 60_000)).toBe(false);
  expect(isTooFast([...log, at(85, 0.8)], 90 * 60_000)).toBe(true);
  expect(isTooFast([at(0, 0.95), at(5, 0.9), at(55, 0.85), at(105, 0.8)], 106 * 60_000)).toBe(false);
  // Charging on the way starts it anew.
  expect(isTooFast([...log, at(47, 0.85, true), at(49, 0.9)], 50 * 60_000)).toBe(false);
  expect(isTooFast([...log, at(49, 0.9), at(50, 0.85)], 51 * 60_000)).toBe(false);
});

const fix = (metres: number, t: number, accuracy: number | null = 10) => ({ lat: 47 + metres / 111195, lng: 11, ele: null, accuracy, t });

test('a rest ends once the person has walked on for sure', () => {
  const rest: Rest = { since: 1000, at: fix(0, 500) };
  // Handed over late, from before the rest.
  expect(walksOn(rest, [fix(60, 800), fix(80, 900)])).toBe(false);
  expect(rest.at?.t).toBe(900);
  // Noise of a rough position.
  expect(walksOn(rest, [fix(140, 2000, 65)])).toBe(false);
  expect(walksOn(rest, [fix(150, 2500, null), fix(400, 2600, -1)])).toBe(false);
  expect(walksOn(rest, [fix(110, 3000)])).toBe(false);
  expect(walksOn(rest, [fix(125, 4000)])).toBe(true);
  expect(walksOn(rest, [fix(150, 5000, 65)])).toBe(true);
  // Very rough, but too far away to be the same place.
  expect(walksOn(rest, [fix(170, 6000, 800)])).toBe(false);
  expect(walksOn(rest, [fix(185, 7000, 800)])).toBe(true);
});

test('a rest without a known place starts at the first position', () => {
  const rest: Rest = { since: 0, at: null };
  expect(walksOn(rest, [fix(500, 100)])).toBe(false);
  expect(walksOn(rest, [fix(0, 200)])).toBe(true);
});

test('a timer that was held up says nothing about a rest', () => {
  expect(quietTime(120_000)).toBe(300_000);
  expect(isOnTime(1000, 1200)).toBe(true);
  expect(isOnTime(1000, 60_000)).toBe(false);
});
