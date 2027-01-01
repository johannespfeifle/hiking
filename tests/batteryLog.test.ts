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

test('with steps of 1 %, the use per hour needs half an hour, or 5 % of the battery', () => {
  // 6 % per hour. Each step is only seen up to 2 minutes later.
  const log = [at(0, 0.9), at(11, 0.89), at(20, 0.88), at(31, 0.87)];
  expect(drain(log)).toBeNull();
  expect(drain([...log, at(41, 0.86)])!.perHour).toBeCloseTo(6);
  // Much faster than that, so nobody has to wait for so long.
  expect(drain([at(0, 0.9), at(4, 0.89), at(8, 0.88), at(12, 0.87), at(16, 0.86), at(20, 0.85), at(24, 0.84)])!.perHour).toBeCloseTo(15);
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
  expect(text).toContain('\n09:00:00,95,,,map,normal,hiking,0,0,,,,,,,,,,,start\n');
  expect(text).toContain('\n11:40:00,85,,yes,off,normal,hiking,2,20,,,,,,,,,,,\n');
});

test('the file says how many positions were good enough, and how exact they were', () => {
  const text = batteryText('Walk', '', [
    at(0, 0.9, { event: 'start', gps: 'live', wakes: 0, fixes: 0, kept: 0, accuracy: null }), at(5, 0.9, { kept: 19, accuracy: 6 }),
    at(11, 0.9, { fixes: 80, kept: 0, accuracy: 310, event: 'end' }),
  ]);
  expect(text).toContain('  Normal: 6 min\n  Every position, while the app was open: 5 min\n  It woke the app 4 times and brought 100 positions, 19 of them good enough for the track\n');
  expect(text).toContain('\n09:05:00,90,,,off,normal,hiking,2,20,19,6,,,,,,,,,\n09:11:00,90,,,off,normal,hiking,2,80,0,310,,,,,,,,,end\n');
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

test('the file says where the battery and the mobile data went, if the phone tells enough', () => {
  const used = (mobile: number | undefined, more = {}) => ({ seconds: 1, wakeups: 10, network: '', mobile, ...more });
  const log = [
    at(0, 0.9, { event: 'start', screen: 'map', brightness: 1 }), at(2, 0.89, { used: used(3_000_000, { graphics: 20, answered: 40 }) }),
    at(4, 0.89, { screen: 'locked', used: used(0) }), at(34, 0.87, { screen: 'locked', used: used(200_000) }),
    at(54, 0.86, { screen: 'map', brightness: 0.5, used: used(100_000) }), at(56, 0.85, { used: used(1_000_000, { graphics: 10, answered: 2 }), event: 'end' }),
  ];
  const text = batteryText('Walk', '', log);
  expect(text).toContain('Screen\n  Phone locked: 52 min, 3 % of the battery, 0.3 MB of mobile data\n  Map in view: 4 min, 2 % of the battery, 4.0 MB of mobile data\nGPS\n');
  expect(text).toContain('  The graphics chip worked for it for 30 s\n  The map asked 42 times for something that the phone had already, without waking the mobile radio\nBrightness of the screen: 75 %\n');
  expect(text).toContain(',1.0,10,,20.0,40,3000,,\n');
  // With steps of 5 %, nobody knows which part took them.
  expect(batteryText('Walk', '', log.map((e) => ({ ...e, level: 0.9 })))).toContain('  Phone locked: 52 min, 0.3 MB of mobile data\n');
});

test('what the app used is counted from one entry to the next, also after it was started again', () => {
  const lte = 'CTRadioAccessTechnologyLTE';
  const [a, b] = [{ seconds: 10, wakeups: 100, joules: 20, network: lte }, { seconds: 12, wakeups: 130, joules: 25, network: '' }];
  expect(usedSince(a, b)).toEqual({ seconds: 2, wakeups: 30, joules: 5, network: '' });
  expect(usedSince(b, a)).toEqual(a); // A new start.
  expect(usedSince(null, a)).toEqual(a);
  expect(usedSince(a, null)).toBeNull();
  // The phone itself goes on counting its mobile data, unless it was started again as well.
  expect(usedSince({ ...b, mobile: 500 }, { ...a, mobile: 800, answered: 7 })).toEqual({ ...a, mobile: 300, answered: 7 });
  expect(usedSince({ ...a, mobile: 500, answered: 7 }, { ...b, mobile: 20, answered: 9 })).toEqual({ seconds: 2, wakeups: 30, joules: 5, network: '', answered: 2 });
  expect(usedSince(null, { ...a, mobile: 800 })).toEqual(a);
  expect(isNews(at(0, 0.9, { used: a }), at(1, 0.9, { used: { ...a, seconds: 11 } }))).toBe(false);
  expect(isNews(at(0, 0.9, { used: a }), at(1, 0.9, { used: b }))).toBe(true);
});
