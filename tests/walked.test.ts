import { expect, test } from 'vitest';
import type { Fix } from '../src/lib/geo';
import { findWay, type Way } from '../src/lib/walked';

type Place = [metres: number, seconds: number, more?: Partial<Fix>];
const WALK: Way = { step: 5, fastest: 3 };
/** Which of these places, in metres to the north after so many seconds, become points of the track. */
async function kept(places: Place[], way: Partial<Way> = {}, start = -1) {
  const fixes = places.map(([metres, seconds, more]): Fix => ({ lat: 47 + metres / 111195, lng: 11, ele: null, accuracy: 5, speed: 1, t: seconds * 1000, ...more }));
  return (await findWay(start)(fixes, { ...WALK, ...way })).map((f) => Math.round((f.lat - 47) * 111195));
}
const line = (from: number, to: number, seconds: number, more?: Partial<Fix>): Place[] =>
  Array.from({ length: (to - from) / 10 + 1 }, (_, i) => [from + i * 10, seconds + i * 10, more]);

test('the track leaves out old, rough and unknown positions', async () => {
  expect(await kept([[0, 10], [10, 20], [20, 20], [20, 15], [30, 40]], {}, 9000)).toEqual([0, 10, 30]);
  expect(await kept([[0, 10], [10, 20]], {}, 15_000)).toEqual([10]);
  expect(await kept([[0, 0], [10, 10, { accuracy: 80 }], [20, 20, { accuracy: null }], [30, 30, { accuracy: -1 }], [40, 40]])).toEqual([0, 40]);
});

test('a rough position only counts without an exact one for a while', async () => {
  // GPS is still starting.
  expect(await kept([[0, 2, { accuracy: 18 }], [3, 5, { accuracy: 9 }], [20, 20]])).toEqual([3, 20]);
  expect(await kept([...line(0, 20, 0), [30, 25, { accuracy: 15 }], [30, 30]])).toEqual([0, 10, 20, 30]);
  // A gorge.
  expect(await kept([...line(0, 20, 0), [60, 55, { accuracy: 30 }], [100, 95, { accuracy: 50 }]])).toEqual([0, 10, 20, 60]);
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
  expect(await kept([...line(0, 30, 0), ...still, ...line(40, 70, 650)], { steps })).toEqual([0, 10, 20, 30, 50, 60, 70]);
  expect(await kept([...line(0, 30, 0), ...still, ...line(40, 70, 650)])).toEqual([0, 10, 20, 30, 60, 70]);
});

test('nobody who moves slowly gets lost, even if the step counter is wrong', async () => {
  const slow: Partial<Fix> = { speed: 0.3 };
  const places = Array.from({ length: 41 }, (_, i): Place => [i * 5, i * 17, slow]);
  expect(await kept(places, { steps: async () => 30 })).toHaveLength(41);
  expect((await kept(places, { steps: async () => 0 })).length).toBeGreaterThan(33);
});
