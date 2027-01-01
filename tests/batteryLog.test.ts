import { expect, test } from 'vitest';
import { batteryText, drain, isNews, middle, usedSince, type PowerEntry } from '../src/lib/batteryLog';

const START = new Date(2026, 11, 25, 9, 0).getTime();
const at = (minutes: number, level: number | null, more: Partial<PowerEntry> = {}): PowerEntry => ({
  t: START + minutes * 60_000, event: '', level, charging: false, lowPower: false, screen: 'off', gps: 'normal', map: 'hiking', wakes: 2, fixes: 20, ...more,
});

test('an entry is only written if something changed, or after a while', () => {
  expect(isNews(at(0, 0.9), at(2, 0.9, { wakes: 9 }))).toBe(false);
  expect(isNews(at(0, 0.9), at(5, 0.9))).toBe(true);
  expect(isNews(at(0, 0.9), at(1, 0.85))).toBe(true);
  expect(isNews(at(0, 0.9), at(1, 0.9, { screen: 'map' }))).toBe(true);
  expect(isNews(at(0, 0.9), at(1, 0.9, { event: 'pause' }))).toBe(true);
});

test('the use per hour counts from the first step to the last one', () => {
  // Really 4 % per hour, from 94 %. The phone rounds to steps of 5 %, so start and end alone would say 95 to 80 in 3 hours.
  const log = [at(0, 0.95), at(22.5, 0.9), at(60, 0.9), at(97.5, 0.85), at(172.5, 0.8), at(180, 0.8, { event: 'end' })];
  expect(drain(log)!.perHour).toBeCloseTo(4);
  expect(drain(log.slice(0, 3))).toBeNull(); // only one step
  expect(drain([])).toBeNull();
  expect(drain([at(0, null), at(60, null)])).toBeNull();
  expect(drain([...log.slice(0, 3), at(80, 0.95, { charging: true }), ...log.slice(3)])).toBeNull();
  // A cable at the very start, before the first step, does not matter.
  expect(drain([at(0, 0.95, { charging: true }), ...log.slice(1)])!.perHour).toBeCloseTo(4);
});

test('the file says how long the screen was on, and lists every entry', () => {
  const text = batteryText('Walk', 'App 1.0.0, ios 26.5', [
    at(0, 0.95, { event: 'start', screen: 'map', wakes: 0, fixes: 0 }), at(10, 0.95), at(60, 0.9, { gps: 'rest' }), at(75, 0.9, { screen: 'numbers' }),
    at(80, 0.9), at(160, 0.85, { lowPower: true }), at(200, 0.85, { event: 'end' }),
  ]);
  expect(text).toContain('App 1.0.0, ios 26.5');
  expect(text).toContain('Battery: 95 % to 85 %');
  expect(text).toContain('Use: 3.0 % per hour');
  expect(text).toContain('  Phone locked or another app: 3 h 05\n  Map in view: 10 min\n  Only numbers in view: 5 min\nGPS\n  Normal: 3 h 05\n  Off while you stood still, with a look every minute: 15 min\n  It woke the app 12 times and brought 120 positions');
  expect(text).toContain('\n09:00:00,95,,,map,normal,hiking,0,0,,,,,,,start\n');
  expect(text).toContain('\n11:40:00,85,,yes,off,normal,hiking,2,20,,,,,,,\n');
});

test('the file says how many positions were good enough, and how exact they were', () => {
  const text = batteryText('Walk', '', [
    at(0, 0.9, { event: 'start', gps: 'live', wakes: 0, fixes: 0, kept: 0, accuracy: null }), at(5, 0.9, { kept: 19, accuracy: 6 }),
    at(11, 0.9, { fixes: 80, kept: 0, accuracy: 310, event: 'end' }),
  ]);
  expect(text).toContain('  Normal: 6 min\n  Every position, while the app was open: 5 min\n  It woke the app 4 times and brought 100 positions, 19 of them good enough for the track\n');
  expect(text).toContain('\n09:05:00,90,,,off,normal,hiking,2,20,19,6,,,,,\n09:11:00,90,,,off,normal,hiking,2,80,0,310,,,,,end\n');
  expect(middle([12, 5.4, 300])).toBe(12);
  expect(middle([])).toBeNull();
});

test('the file tells a locked phone from another app', () => {
  const text = batteryText('Walk', '', [
    at(0, 0.9, { event: 'start', screen: 'map' }), at(1, 0.9), at(3, 0.9, { screen: 'locked' }), at(33, 0.9, { screen: 'map' }), at(34, 0.9),
    at(36, 0.9, { screen: 'other' }), at(50, 0.9, { screen: 'map' }), at(51, 0.9), at(52, 0.9, { screen: 'map', event: 'end' }),
  ]);
  expect(text).toContain('  Phone locked: 32 min\n  Another app in front: 16 min\n  Map in view: 3 min\n  Phone locked or another app: 1 min\n');
});

test('what the app used is counted from one entry to the next, also after it was started again', () => {
  const lte = 'CTRadioAccessTechnologyLTE';
  const [a, b] = [{ seconds: 10, wakeups: 100, joules: 20, network: lte }, { seconds: 12, wakeups: 130, joules: 25, network: '' }];
  expect(usedSince(a, b)).toEqual({ seconds: 2, wakeups: 30, joules: 5, network: '' });
  expect(usedSince(b, a)).toEqual(a); // A new start.
  expect(usedSince(null, a)).toEqual(a);
  expect(usedSince(a, null)).toBeNull();
  expect(isNews(at(0, 0.9, { used: a }), at(1, 0.9, { used: { ...a, seconds: 11 } }))).toBe(false);
  expect(isNews(at(0, 0.9, { used: a }), at(1, 0.9, { used: b }))).toBe(true);
});
