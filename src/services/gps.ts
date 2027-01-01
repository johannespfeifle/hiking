import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import type { PhoneState } from '../lib/batteryLog';
import { knownHeight, type Fix } from '../lib/geo';
import { belowSea } from './seaLevel';

/** For Android, where a service keeps the recording alive. The iPhone has its own code in gps.ios.ts. */
const TASK = 'record-hike';
let waiting: Location.LocationObject[] = [];
let listener = async () => {};

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  if (error) return console.warn('Location updates failed:', error.message);
  waiting.push(...data.locations);
  await listener();
});

/** Android wakes the app for every position, and allows no other request while the app is in the background. */
export async function startGps(metres: number, _collect: number, _isWorkout: boolean) {
  if (await isGpsOn()) return;
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: Location.Accuracy.Highest,
    distanceInterval: metres,
    foregroundService: {
      notificationTitle: 'Recording',
      notificationBody: 'Your location is being recorded on this phone.',
    },
  });
}

export async function stopGps() {
  waiting = [];
  if (await isGpsOn()) await Location.stopLocationUpdatesAsync(TASK);
}
export const isGpsOn = () => Location.hasStartedLocationUpdatesAsync(TASK);
export const onFixes = (take: () => Promise<void>) => void (listener = take);

/** What came since the last call. */
export async function takeFixes(): Promise<Fix[]> {
  const news = waiting;
  waiting = [];
  const below = await belowSea();
  const height = (h: number | null) => (h === null || below === null ? null : h - below);
  return news.map(({ coords: { latitude, longitude, altitude, altitudeAccuracy, accuracy, speed, heading }, timestamp }) => ({
    t: timestamp, lat: latitude, lng: longitude, ele: height(knownHeight(altitude, altitudeAccuracy)), accuracy, speed, baro: null,
    // Android says 0 if it does not know the direction.
    course: heading || null,
  }));
}

export const countSteps = async (_from: number, _to: number): Promise<number | null> => null;
export const isLocked = async (): Promise<boolean | null> => null;
export const usage = async (): Promise<PhoneState | null> => null;
export const restMap = async (_: boolean) => false;
