import { requireOptionalNativeModule } from 'expo';
import * as Location from 'expo-location';
import type { PhoneState } from '../lib/batteryLog';
import { knownHeight, type Fix } from '../lib/geo';
import { barometerAt } from './barometer';

/** Own code for the iPhone, in `modules/background-session`. */
const native = requireOptionalNativeModule<{
  start(metres: number, collect: number, isWorkout: boolean): Promise<void>;
  stop(): Promise<void>;
  isOn(): Promise<boolean>;
  take(): Promise<{ positions: number[][]; pressures: number[] }>;
  steps(from: number, to: number): Promise<number | null>;
  isLocked(): Promise<boolean>;
  usage(): Promise<PhoneState>;
  restMap(rests: boolean): Promise<boolean>;
  addListener(name: 'onPositions', listener: () => void): unknown;
}>('BackgroundSession');

/** Turns on the best GPS there is. A position comes every so many metres, and with the screen off they are handed over together after `collect` milliseconds. */
export async function startGps(metres: number, collect: number, isWorkout: boolean) {
  if (!native) throw new Error('This version of the app cannot record. Install it again.');
  await native.start(metres, collect, isWorkout);
}

/** Older versions of the app recorded in another way. iOS would go on with that after an update. */
const OLD = 'record-hike';
export async function stopGps() {
  await native?.stop();
  if (await Location.hasStartedLocationUpdatesAsync(OLD)) await Location.stopLocationUpdatesAsync(OLD);
}
export const isGpsOn = async () => (await native?.isOn()) ?? false;
export const onFixes = (listener: () => Promise<void>) => void native?.addListener('onPositions', () => void listener());

/** What came since the last call. */
export async function takeFixes(): Promise<Fix[]> {
  if (!native) return [];
  const { positions, pressures } = await native.take();
  const baro = barometerAt(positions.map(([t]) => t), pressures);
  return positions.map(([t, lat, lng, height, heightAccuracy, accuracy, speed, speedAccuracy, course, courseAccuracy], i) => ({
    t, lat, lng, ele: knownHeight(height, heightAccuracy), accuracy, speed, speedAccuracy, course, courseAccuracy, baro: baro[i],
  }));
}

/** How many steps the person took between two times, or null without a step counter or the permission "Motion & Fitness". */
export const countSteps = async (from: number, to: number) => (await native?.steps(from, to)) ?? null;
/** Null if the phone cannot tell. */
export const isLocked = async () => (await native?.isLocked()) ?? null;
export const usage = async () => (await native?.usage()) ?? null;
/** While the map rests, it loads nothing new, as long as a recording runs. Afterwards, this says whether it missed something that could be loaded now. */
export const restMap = async (rests: boolean) => (await native?.restMap(rests)) ?? false;
