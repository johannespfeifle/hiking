import { expect, test, vi } from 'vitest';
import { toSeaLevel } from '../src/services/seaLevel';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-location/next', () => ({ Location: { getPosition: async () => ({ altitude: 1550, mslAltitude: 1500 }) } }));

test('the recording and a single position of an iPhone give the same height', async () => {
  // The recording measures from the ellipsoid, a single position from the sea.
  expect(await toSeaLevel([{ altitude: 1550, altitudeAccuracy: 5 }])).toEqual([1500]);
  expect(await toSeaLevel([{ altitude: 1500, altitudeAccuracy: 5 }], true)).toEqual([1500]);
  expect(await toSeaLevel([{ altitude: 0, altitudeAccuracy: -1 }], true)).toEqual([null]);
});
