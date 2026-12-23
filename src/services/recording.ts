import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { store } from '../data';
import { acceptFix } from '../lib/geo';
import { formatDate } from '../lib/format';
import { GPS_MODES, toGpsMode, type GpsMode } from './gpsModes';
import { followFixes, getNavigation, setNavigation } from './navigation';

export const canRecord = true;
const TASK = 'record-hike';
const LOW_BATTERY = 0.2;

/** Set once the battery ran low during this hike. */
let forcedSaver = false;

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  if (error) {
    console.warn('Location updates failed:', error.message);
    return;
  }
  save(data.locations);
  await saveLowBattery().catch((e) => console.warn('Could not switch to the saver:', e));
});

const gpsMode = (): GpsMode => (forcedSaver ? 'saver' : toGpsMode(store.getSetting('gps')));

function save(locations: Location.LocationObject[]) {
  const fixes = locations.map(({ coords, timestamp }) => ({
    lat: coords.latitude,
    lng: coords.longitude,
    ele: coords.altitude,
    accuracy: coords.accuracy,
    t: timestamp,
  }));
  const { maxAccuracy } = GPS_MODES[gpsMode()];
  if (store.activeHike()?.status === 'recording') followFixes(fixes);
  store.addFixes(fixes, (fix, start, previous) => acceptFix(fix, start, previous, maxAccuracy));
}

/** Android does not allow this change while the app is in the background. */
async function saveLowBattery() {
  if (forcedSaver || Platform.OS !== 'ios' || store.getSetting('autoSaver') === 'off' || gpsMode() === 'saver') return;
  const level = await batteryLevel();
  if (level === null || level > LOW_BATTERY || store.activeHike()?.status !== 'recording') return;
  forcedSaver = true;
  await updateGps();
}

const batteryLevel = async () => {
  const level = await Battery.getBatteryLevelAsync().catch(() => -1);
  return level >= 0 ? level : null;
};

/**
 * Stores one point right away. At the start, the next one only comes after some metres of
 * walking. At the end, iOS drops batched points it has not handed over yet, so this at least
 * stores where the hike really ended.
 */
async function saveCurrentPosition() {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000));
  const position = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null);
  const result = await Promise.race([position, timeout]);
  if (result) save([result]);
}

async function startUpdates() {
  if (!(await Location.hasServicesEnabledAsync())) {
    throw new Error('Location Services are turned off. Turn them on in the settings of your phone.');
  }
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Recording needs your location. Allow it for this app in the settings of your phone.');
  }
  if (permission.ios?.accuracy === 'reduced') {
    throw new Error('Recording needs "Precise Location". Turn it on for this app in the iPhone settings.');
  }
  await requestUpdates();
}

async function requestUpdates() {
  const mode = GPS_MODES[gpsMode()];
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: mode.accuracy,
    distanceInterval: mode.distance,
    // With the screen off, hand over points in batches instead of waking the app for each one.
    // With a route, more often, so that a wrong turn is noticed in time.
    deferredUpdatesInterval: getNavigation() ? 60_000 : mode.batch,
    activityType: Location.ActivityType.Fitness,
    // iOS can pause GPS by itself, but does not reliably start it again after a rest.
    pausesUpdatesAutomatically: false,
    // Keeps recording with the screen off, with "While Using the App" permission only.
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Recording your hike',
      notificationBody: 'Your location is being recorded on this phone.',
    },
  });
}

/** Applies a changed GPS mode or a new route to the running recording. */
export async function updateGps() {
  if (store.activeHike()?.status !== 'recording') return;
  if (Platform.OS === 'android' && AppState.currentState !== 'active') return;
  await requestUpdates();
}

async function stopUpdates() {
  if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK);
}

export async function startHike() {
  forcedSaver = false;
  await startUpdates();
  const now = Date.now();
  store.startHike(`Hike on ${formatDate(now)}`, now, await batteryLevel());
  void saveCurrentPosition();
}

export async function pauseHike(id: string) {
  await saveCurrentPosition();
  store.pauseHike(id, Date.now());
  await stopUpdates();
}

export async function resumeHike(id: string) {
  await startUpdates();
  store.resumeHike(id, Date.now());
  void saveCurrentPosition();
}

export async function finishHike(id: string) {
  if (store.getHike(id)?.status === 'recording') await saveCurrentPosition();
  store.finishHike(id, Date.now(), await batteryLevel());
  setNavigation(null);
  await stopUpdates();
}

/** After a crash or restart: a hike that no longer receives GPS points becomes paused. */
export async function recoverHike() {
  const hike = store.activeHike();
  if (hike?.status === 'recording' && !(await Location.hasStartedLocationUpdatesAsync(TASK))) {
    const last = store.hikePoints(hike.id).at(-1);
    store.pauseHike(hike.id, Math.max(hike.segmentStartedAt, last?.t ?? 0));
  } else if (hike?.status !== 'recording') {
    await stopUpdates();
  }
}
