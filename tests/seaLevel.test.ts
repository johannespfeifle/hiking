import { expect, test, vi } from 'vitest';
import { toSeaLevel } from '../src/services/seaLevel';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
const last = vi.hoisted(() => ({ position: { altitude: 0, mslAltitude: 0 } }));
vi.mock('expo-location/next', () => ({ Location: { getPosition: async () => last.position } }));

test('a position without GPS does not say how far the sea is', async () => {
  expect(await toSeaLevel([{ altitude: 1550, altitudeAccuracy: 5 }])).toEqual([null]);
  last.position = { altitude: 1550, mslAltitude: 1500 };
});

test('the recording and a single position of an iPhone give the same height', async () => {
  // The recording measures from the ellipsoid, a single position from the sea.
  expect(await toSeaLevel([{ altitude: 1550, altitudeAccuracy: 5 }])).toEqual([1500]);
  expect(await toSeaLevel([{ altitude: 1500, altitudeAccuracy: 5 }], true)).toEqual([1500]);
  expect(await toSeaLevel([{ altitude: 0, altitudeAccuracy: -1 }], true)).toEqual([null]);
});
