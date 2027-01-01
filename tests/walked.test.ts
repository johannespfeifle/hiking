import { expect, test } from 'vitest';
import type { Fix } from '../src/lib/geo';
import { findWay, type Way } from '../src/lib/walked';

type Place = [metres: number, seconds: number, more?: Partial<Fix>];
const WALK: Way = { step: 5, fastest: 3 };
const measured = (places: Place[]) =>
  places.map(([metres, seconds, more]): Fix => ({ lat: 47 + metres / 111195, lng: 11, ele: null, accuracy: 5, speed: 1, t: seconds * 1000, ...more }));
const metres = (fixes: Fix[]) => fixes.map((f) => Math.round((f.lat - 47) * 111195));
/** Which of these places, in metres to the north after so many seconds, become points of the track. */
const kept = async (places: Place[], way: Partial<Way> = {}, start = -1) => metres(await findWay(start)(measured(places), { ...WALK, ...way }));
const line = (from: number, to: number, seconds: number, more?: Partial<Fix>): Place[] =>
  Array.from({ length: (to - from) / 10 + 1 }, (_, i) => [from + i * 10, seconds + i * 10, more]);

test('the track leaves out old, rough and unknown positions', async () => {
  expect(await kept([[0, 10], [10, 20], [20, 20], [20, 15], [30, 40]], {}, 9000)).toEqual([0, 10, 30]);
  expect(await kept([[0, 10], [10, 20]], {}, 15_000)).toEqual([10]);
  expect(await kept([[0, 0], [10, 10, { accuracy: 80 }], [20, 20, { accuracy: null }], [30, 30, { accuracy: -1 }], [40, 40]])).toEqual([0, 40]);
});

test('rough positions count, for example while GPS starts or in a gorge, but not the very rough ones', async () => {
  expect(await kept([[0, 2, { accuracy: 45 }], [6, 7, { accuracy: 18 }], [20, 20]])).toEqual([0, 6, 20]);
  expect(await kept([...line(0, 20, 0), [60, 55, { accuracy: 30 }], [100, 95, { accuracy: 55 }]])).toEqual([0, 10, 20, 60]);
});

test('whoever still stands at the start begins at the most exact position, not at the very first one', async () => {
  const stands: Place[] = [[-25, 2, 40], [-12, 6, 25], [2, 10, 14], [-9, 13, 22]].map(([m, s, accuracy]) => [m, s, { accuracy, speed: 0.2 }]);
  const walks = line(10, 50, 20);
  const from = (second: number) => async (_: number, to: number) => Math.max(0, to / 1000 - second) * 2;
  expect(await kept([...stands, ...walks], { steps: from(14) }, 0)).toEqual([2, 10, 20, 30, 40, 50]);
  // But they were still there later than that position, so this is the time at which the line begins.
  const [first] = await findWay(0)(measured([...stands, ...walks]), { ...WALK, steps: from(14) });
  expect(first).toMatchObject({ t: 13_000, accuracy: 14 });
  // An exact one is there at once.
  expect(await kept([...stands, [3, 14, { speed: 0 }], ...walks], { steps: from(60) }, 0)).toEqual([3, 10, 20, 30, 40, 50]);
  // Under a roof it never gets exact. Then one is better than none.
  expect(await kept(Array.from({ length: 30 }, (_, i): Place => [i % 4, i * 10, { accuracy: 30, speed: 0 }]), { steps: async () => 0 }, 0)).toHaveLength(1);
});

test('whoever goes at once loses nothing of the start, however rough it is', async () => {
  const goes: Place[] = [[0, 1, 45], [7, 6, 38], [14, 11, 30], [21, 16, 21]].map(([m, s, accuracy]) => [m, s, { accuracy }]);
  const all = [0, 7, 14, 21, 30, 40];
  expect(await kept([...goes, ...line(30, 40, 24)], { steps: async (from, to) => (to - from) / 500 }, 0)).toEqual(all);
  // Without a step counter, nobody knows that they stand.
  expect(await kept([...goes, ...line(30, 40, 24)], { steps: async () => null }, 0)).toEqual(all);
  // On a bike, without steps, it takes four positions to be sure. The line still begins where the ride did.
  const rides = [0, 20, 40, 60, 80, 100].map((m, i): Place => [m, 1 + i * 4, { accuracy: 40 - 4 * i, speed: 5 }]);
  expect(await kept(rides, { step: 10, fastest: 20, steps: async () => 0 }, 0)).toEqual([0, 20, 40, 60, 80, 100]);
});

test('a step counter that is late cuts nothing off the start', async () => {
  // They stand for 20 seconds, then run, and first GPS is too rough to know how fast. With the app open, each position comes at once.
  const runs = Array.from({ length: 20 }, (_, i): Place => {
    const [second, accuracy] = [2 + i * 2, 45 - i];
    return [Math.max(0, second - 20) * 3, second, { accuracy, speed: accuracy > 33 ? null : 3, speedAccuracy: 0.5 }];
  });
  for (const late of [0, 5, 8, 15]) {
    let now = 0;
    const steps = async (_: number, to: number) => (Math.max(0, Math.min(to / 1000, now - late) - 20) * 5) / 2;
    const add = findWay(0);
    const track: number[] = [];
    for (const fix of measured(runs)) {
      now = fix.t / 1000;
      track.push(...metres(await add([fix], { ...WALK, fastest: 8, steps })));
    }
    // A straight line from where they stood to the first position that is sure.
    expect(track[0]).toBe(0);
    expect(track[1]).toBeLessThanOrEqual(18);
    expect(track.at(-1)).toBe(60);
  }
});

test('a position that jumps away needs a second one that agrees', async () => {
  // Out and back again, as rough positions do.
  expect(await kept([[0, 0], [10, 10], [60, 11], [20, 20], [30, 30]])).toEqual([0, 10, 20, 30]);
  expect(await kept([[0, 0], [10, 10], [60, 11], [-40, 12], [20, 20]])).toEqual([0, 10, 20]);
  // Really somewhere else, for example after a tunnel.
  expect(await kept([[0, 0], [10, 10], [20, 20], [900, 60], [910, 70], [920, 80]])).toEqual([0, 10, 20, 910, 920]);
});

test('what is a jump depends on the sport, and on how fast the phone says it is', async () => {
  const fast = (speed: number): Place[] => [[0, 0, { speed }], [20, 3, { speed }], [40, 6, { speed }], [85, 9, { speed }]];
  expect(await kept(fast(6))).toEqual([0, 20, 40]);
  expect(await kept(fast(6), { fastest: 20 })).toEqual([0, 20, 40, 85]);
  expect(await kept(fast(8))).toEqual([0, 20, 40, 85]);
});

test('positions from Wi-Fi never count once GPS has shown itself', async () => {
  const wifi = { speed: -1, accuracy: 8 };
  expect(await kept([...line(0, 30, 0), ...line(200, 300, 40.437, wifi), ...line(140, 160, 141)])).toEqual([0, 10, 20, 30, 140, 150, 160]);
  // A phone that never shows it: after a while, all count.
  const places = line(0, 400, 0.437, wifi);
  expect((await kept(places, { steps: async () => 50 })).length).toBeGreaterThan(20);
});

test('whoever stands still makes no track, and the way on begins with the first steps', async () => {
  const still = Array.from({ length: 60 }, (_, i): Place => [30 + 9 * Math.sin(i), 40 + i * 10, { speed: 0.1 }]);
  const steps = async (_: number, to: number) => (to > 30_000 && to < 660_000 ? 0 : 50);
  expect(await kept([...line(0, 30, 0), ...still, ...line(40, 70, 650)], { steps })).toEqual([0, 10, 20, 30, 40, 50, 60, 70]);
  expect(await kept([...line(0, 30, 0), ...still, ...line(40, 70, 650)])).toEqual([0, 10, 20, 30, 40, 50, 60, 70]);
});

test('at a traffic light, no position counts, although the step counter only notices it half a minute later', async () => {
  const waits: Place[] = [[36, 38], [29, 44], [35, 50], [41, 56]].map(([m, s]) => [m, s, { speed: 0.2 }]);
  expect(await kept([...line(0, 30, 0), ...waits, ...line(40, 70, 62)], { steps: async () => 40 })).toEqual([0, 10, 20, 30, 40, 50, 60, 70]);
});

test('whoever runs and then walks, or rides up a hill, has not stopped', async () => {
  const places = (fast: number, slow: number): Place[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i * 10, i < 4 ? i * 3 : 9 + (i - 3) * 9, { speed: i < 4 ? fast : slow }]);
  for (const [fast, slow] of [[3.6, 1.1], [9, 2.4], [1.4, 0.5]]) {
    expect(await kept(places(fast, slow), { steps: async () => 40, fastest: 20 })).toEqual([0, 10, 20, 30, 40, 50, 60, 70]);
  }
  // So steep that they creep: it takes a moment until that is sure, and then nothing is missing.
  const steep = Array.from({ length: 12 }, (_, i): Place => [35 + i * 5, 34 + i * 14, { speed: 0.36 }]);
  expect(await kept([...line(0, 30, 0, { speed: 1.5 }), ...steep], { steps: async () => 40 })).toEqual([0, 10, 20, 30, ...steep.map(([metres]) => metres)]);
});

test('after a while in a hut, neither GPS that moves around nor a few steps make a scribble, and the way on is complete', async () => {
  const sits = Array.from({ length: 10 }, (_, i): Place => [30, 40 + i * 10, { speed: 0.1 }]);
  const hut = Array.from({ length: 180 }, (_, i): Place => [30 + 28 * Math.sin(i / 3), 140 + i * 10, { speed: 1.5, speedAccuracy: 0.5, accuracy: 20 }]);
  for (const steps of [async (from: number) => (from > 130_000 ? 40 : 0), undefined]) {
    expect(await kept([...line(0, 30, 0), ...sits, ...hut, ...line(40, 100, 1950)], { steps })).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  }
});

test('nobody who moves slowly gets lost, even if the step counter is wrong', async () => {
  const slow: Partial<Fix> = { speed: 0.3 };
  const places = Array.from({ length: 41 }, (_, i): Place => [i * 5, i * 17, slow]);
  expect(await kept(places, { steps: async () => 30 })).toHaveLength(41);
  expect((await kept(places, { steps: async () => 0 })).length).toBeGreaterThan(33);
});

test('under a roof, GPS measures a speed for someone who sits, and says that it is not sure', async () => {
  const sits = (speedAccuracy: number) => Array.from({ length: 60 }, (_, i): Place => [30 + 12 * Math.sin(i), 31 + i * 10, { speed: 0.9, speedAccuracy, accuracy: 24 }]);
  expect(await kept([...line(0, 30, 0), ...sits(0.8)], { steps: async () => 0 })).toEqual([0, 10, 20, 30]);
  expect((await kept([...line(0, 30, 0), ...sits(0.3)], { steps: async () => 0 })).length).toBeGreaterThan(20);
});

test('where a phone without a step counter is not sure for a while, nothing of the way is missing', async () => {
  const places = Array.from({ length: 60 }, (_, i): Place => [i * 5, i * 5, i > 20 && i < 36 ? { speed: 1, speedAccuracy: 1, accuracy: 14 } : {}]);
  const all = places.map(([metres]) => metres);
  expect(await kept(places)).toEqual(all.filter((metres) => metres !== 105));
});

test('a phone that is never sure of its speed and counts no steps still records a walk in a forest', async () => {
  const unsure: Partial<Fix> = { speed: 1, speedAccuracy: 2, accuracy: 14 };
  const places = Array.from({ length: 200 }, (_, i): Place => [i * 5 + 6 * Math.sin(i * 1.7), i * 5, unsure]);
  const points = await kept(places);
  expect(points.length).toBeGreaterThan(70);
  expect(points.at(-1)).toBeGreaterThan(850);
});
