import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { store } from '../data';
import { acceptFix, startTime, type Fix } from '../lib/geo';
import { unnamed } from '../lib/routeNames';
import { drain } from '../lib/batteryLog';
import { isOnTime, isTooFast, needsSaver, quietTime, walksOn, type Rest } from '../lib/saving';
import { startSession, stopSession } from './backgroundSession';
import { countWake, logPower, powerLog } from './batteryLog';
import { GPS_MODES, toGpsMode, type GpsMode } from './gpsModes';
import { followFixes, getNavigation, setNavigation } from './navigation';
import { toSeaLevel } from './seaLevel';

export const canRecord = true;
const TASK = 'record-hike';
/** Android does not allow another GPS request while the app is in the background. */
const CAN_ADAPT = Platform.OS === 'ios';

/** The battery is low, or the phone is in Low Power Mode. */
let saving = false;
/** The battery falls faster than it should on a hike. Then the phone looks less closely while it is locked. */
let tooFast = false;
/** While the person rests, the phone only looks for its rough position. */
let rest: Rest | null = null;
let restTimer: ReturnType<typeof setTimeout> | undefined;
/** What was asked for last. Unknown after iOS restarted the app, since it goes on with what it had. */
let asked: { request: string; mode: GpsMode } | null = null;
/** Points from before the saver ended are handed over later. They may still be rough. */
let saverEnd = 0;

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  if (error) {
    console.warn('Location updates failed:', error.message);
    return;
  }
  const fixes = await toFixes(data.locations);
  save(fixes);
  countWake(fixes.length);
  await adapt(fixes).catch((e) => console.warn('Could not adapt the GPS:', e));
  await log();
});

/** For measuring what a hike costs. The app is awake for something else each time. */
const log = (event?: string) =>
  logPower(!isRecording() ? 'off' : rest ? 'rest' : gpsMode(), event).catch((e) => console.warn('Battery log:', e));

// Between the two, the app is only covered for a moment, for example by a message.
AppState.addEventListener('change', async (state) => {
  if (state === 'inactive') return;
  if (tooFast && isRecording()) await requestUpdates().catch((e) => console.warn('Could not adapt the GPS:', e));
  await log();
});

const isRecording = () => store.activeHike()?.status === 'recording';
/** Whoever looks at the map wants to know exactly where they are. The screen needs far more than GPS then. */
const gpsMode = (): GpsMode =>
  saving || (tooFast && AppState.currentState === 'background') ? 'saver' : toGpsMode(store.getSetting('gps'));

/** How much the battery loses in an hour, or null if that is not known yet. `saver`: GPS is only exact while the app is open. */
export const batteryUse = (hikeId: string) => ({ perHour: drain(powerLog(hikeId))?.perHour ?? null, saver: tooFast });

async function toFixes(locations: Location.LocationObject[], single = false): Promise<Fix[]> {
  const heights = await toSeaLevel(locations.map((l) => l.coords), single);
  return locations.map(({ coords, timestamp }, i) => ({
    lat: coords.latitude,
    lng: coords.longitude,
    ele: heights[i],
    accuracy: coords.accuracy,
    t: timestamp,
  }));
}

function save(fixes: Fix[]) {
  const { maxAccuracy } = GPS_MODES[gpsMode()];
  // A rough position during a rest does not mean that the route was left.
  const { since } = rest ?? { since: Infinity };
  if (isRecording()) followFixes(fixes.filter((f) => f.t <= since));
  const limit = (f: Fix) => (f.t < saverEnd ? GPS_MODES.saver.maxAccuracy : maxAccuracy);
  store.addFixes(fixes, (fix, start, previous) => acceptFix(fix, start, previous, limit(fix)));
}

/** Asks for as little GPS as is needed right now. Runs when points arrive, so it wakes nothing extra. */
async function adapt(fixes: Fix[]) {
  if (!CAN_ADAPT || !isRecording()) return;
  await checkBattery();
  if (rest && walksOn(rest, fixes)) rest = null;
  await requestUpdates();
  waitForRest(fixes.at(-1) ?? null);
}

async function checkBattery() {
  if (!CAN_ADAPT || store.getSetting('autoSaver') === 'off') {
    saving = tooFast = false;
    return;
  }
  const lowPowerMode = await Battery.isLowPowerModeEnabledAsync().catch(() => false);
  saving = needsSaver(saving, await batteryLevel(), lowPowerMode);
  const hike = store.activeHike();
  tooFast = !!hike && isTooFast(powerLog(hike.id), Date.now());
}

/** While the person moves, points keep coming and start this again each time. */
function waitForRest(last: Fix | null) {
  clearTimeout(restTimer);
  if (!CAN_ADAPT || rest || saving || store.getSetting('restSaver') === 'off') return;
  const time = quietTime(batchTime());
  const due = Date.now() + time;
  restTimer = setTimeout(() => {
    if (!isRecording()) return;
    if (!isOnTime(due, Date.now())) return waitForRest(last);
    rest = { since: Date.now(), at: last };
    requestUpdates().then(() => log(), (e) => console.warn('Could not adapt the GPS:', e));
  }, time);
}

const batteryLevel = async () => {
  const level = await Battery.getBatteryLevelAsync().catch(() => -1);
  return level >= 0 ? level : null;
};

const wait = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

/** Stores where the phone is now. Without a limit, it waits until the phone knows. */
async function saveCurrentPosition(limit?: number) {
  const position = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null);
  const result = await (limit ? Promise.race([position, wait(limit)]) : position);
  if (!result) return;
  const startedAt = store.activeHike()?.segmentStartedAt ?? 0;
  save((await toFixes([result], true)).map((f) => ({ ...f, t: startTime(f.t, startedAt) })));
}

/** iOS drops batched points it has not handed over yet, so this at least stores where the hike really ended. */
const saveLastPoint = () => saveCurrentPosition(4000);

/**
 * Someone who stands still gets no new position, because the next one only comes after some metres of walking. The first
 * answer is often late or too rough, above all near buildings. So the phone is asked until one is good enough, but not for
 * long. GPS is on anyway at that time.
 */
async function saveFirstPoint() {
  const until = Date.now() + 2 * 60_000;
  const { id, segment } = store.activeHike()!;
  const isMissing = () => {
    const h = store.activeHike();
    return h?.id === id && h.status === 'recording' && h.segment === segment && store.hikePoints(id).at(-1)?.segment !== segment;
  };
  while (isMissing() && Date.now() < until) {
    await saveCurrentPosition();
    if (isMissing()) await wait(3000);
  }
}
const findFirstPoint = () => void saveFirstPoint().catch((e) => console.warn('No first point:', e));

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

/** How long points are collected with the screen off. With a route less, so that a wrong turn is noticed in time. */
const batchTime = () => (getNavigation() ? 60_000 : GPS_MODES[gpsMode()].batch);

/** Does nothing if the phone already does what is needed. */
async function requestUpdates() {
  const name = gpsMode();
  const mode = GPS_MODES[name];
  const options: Location.LocationTaskOptions = {
    // During a rest, 100 m are enough. For that iOS mostly needs no GPS, but it still notices when the person walks on.
    ...(rest
      ? { accuracy: Location.Accuracy.Balanced, distanceInterval: 30, deferredUpdatesInterval: 0 }
      : { accuracy: mode.accuracy, distanceInterval: mode.distance, deferredUpdatesInterval: batchTime() }),
    activityType: Location.ActivityType.Fitness,
    // iOS can pause GPS by itself, but does not reliably start it again after a rest.
    pausesUpdatesAutomatically: false,
    // Keeps recording with the screen off, with "While Using the App" permission only.
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Recording your hike',
      notificationBody: 'Your location is being recorded on this phone.',
    },
  };
  const request = JSON.stringify(options);
  if (request === asked?.request) return;
  await startSession();
  await Location.startLocationUpdatesAsync(TASK, options);
  if (asked?.mode === 'saver' && name !== 'saver') saverEnd = Date.now();
  asked = { request, mode: name };
}

/** Applies a changed GPS mode or a new route to the running recording. */
export async function updateGps() {
  if (!isRecording()) return;
  if (!CAN_ADAPT && AppState.currentState !== 'active') return;
  await checkBattery();
  await requestUpdates();
  await log();
}

async function stopUpdates() {
  clearTimeout(restTimer);
  rest = null;
  asked = null;
  if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK);
  await stopSession();
}

export async function startHike() {
  await checkBattery();
  await startUpdates();
  const now = Date.now();
  store.startHike(unnamed(now, 'Hike'), now, await batteryLevel());
  await log('start');
  findFirstPoint();
}

export async function pauseHike(id: string) {
  await saveLastPoint();
  store.pauseHike(id, Date.now());
  await log('pause');
  await stopUpdates();
}

export async function resumeHike(id: string) {
  await startUpdates();
  store.resumeHike(id, Date.now());
  await log('resume');
  findFirstPoint();
}

export async function finishHike(id: string) {
  if (store.getHike(id)?.status === 'recording') await saveLastPoint();
  await log('end');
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
    await log('restart');
  } else if (hike?.status !== 'recording') {
    await stopUpdates();
  }
}
