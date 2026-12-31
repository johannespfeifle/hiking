import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { store } from '../data';
import { apart, distance, startTime, trackFilter, type Fix } from '../lib/geo';
import { unnamed } from '../lib/routeNames';
import { drain } from '../lib/batteryLog';
import { isExact, watchRests } from '../lib/rest';
import { needsSaver } from '../lib/saving';
import { SPORTS, toSport } from '../lib/sports';
import type { Sport } from '../lib/types';
import { onMotion, startSession, stopSession } from './backgroundSession';
import { barometerAt } from './barometer';
import { countWake, logPower, powerLog } from './batteryLog';
import { GPS_MODES, toGpsMode, type GpsMode } from './gpsModes';
import { getMap, setMap } from './mapState';
import { followFixes, getNavigation, setNavigation } from './navigation';
import { toSeaLevel } from './seaLevel';

export const canRecord = true;
const TASK = 'record-hike';
/** Android does not allow another GPS request while the app is in the background. */
const CAN_ADAPT = Platform.OS === 'ios';

/** The battery is low. */
let saving = false;
/** What was asked for last. Unknown after iOS restarted the app, since it goes on with what it had. */
let asked: { request: string; saver: boolean; resting: boolean } | null = null;
/** Points from before the saver ended are handed over later. They may still be rough. */
let saverEnd = 0;
/** When GPS was off during a rest. Positions from then can be some 100 m off, and the first ones after it as well. */
let dark = { from: Infinity, to: Infinity };
const GPS_START = 10_000; // ms
const isDark = (f: Fix) => f.t > dark.from && (f.t <= dark.to || (f.t <= dark.to + GPS_START && !isExact(f)));
/** The last position that was far enough from the one before to count as walking. */
let passed: Fix | null = null;
const accept = trackFilter();

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  if (error) {
    console.warn('Location updates failed:', error.message);
    return;
  }
  const all = (await toFixes(data.locations)).filter((f) => !isDark(f));
  showPosition(all.at(-1));
  if (all.length === 0) rests.doubt();
  const walked = rests.walked(all);
  const fixes = apart(inView() ? all : walked, passed, step());
  passed = fixes.at(-1) ?? passed;
  const kept = save(fixes);
  if (fixes.length > 0) countWake(fixes, kept);
  await adapt().catch(noAdapt);
  if (fixes.length > 0) await log();
});

/** For measuring what a hike costs. The app is awake for something else each time. */
const log = (event?: string, justLeft?: boolean) =>
  logPower(!isRecording() ? 'off' : inView() ? 'live' : rests.isResting() ? 'rest' : gpsMode(), event, justLeft).catch((e) => console.warn('Battery log:', e));
const noAdapt = (e: unknown) => console.warn('Could not adapt the GPS:', e);

// Between the two, the app is only covered for a moment, for example by a message.
AppState.addEventListener('change', async (state) => {
  if (state === 'inactive') return;
  if (CAN_ADAPT) await adjust().catch(noAdapt);
  // Next time, the track is newer than this.
  if (state === 'background' && getMap().here) setMap({ here: null });
  await log(undefined, state === 'background');
});

const isRecording = () => store.activeHike()?.status === 'recording';
/** What is being recorded. */
const kind = () => SPORTS[toSport(store.activeHike()?.sport)];
const gpsMode = (): GpsMode => (saving ? 'saver' : toGpsMode(store.getSetting('gps')));

/** In Saver, GPS is mostly off anyway. */
const canRest = () => CAN_ADAPT && isRecording() && kind().rests && gpsMode() !== 'saver' && store.getSetting('restSaver') !== 'off';
/** Until there is a first point, GPS is still searching. */
const hasPoint = () => {
  const hike = store.activeHike();
  return !!hike && store.hikePoints(hike.id).at(-1)?.segment === hike.segment;
};
const rests = watchRests({
  isReady: () => canRest() && hasPoint(),
  adjust: () => void adjust().catch(noAdapt),
  note: (event) => void log(event),
});
onMotion(rests.feel);

/**
 * Whoever opens the app wants to know where they are, and most stand still for that. iOS keeps back the points since the last batch until the
 * next one comes, which takes some metres of walking. So it is asked for every position then. The screen needs far more than GPS.
 */
const inView = () => CAN_ADAPT && AppState.currentState !== 'background';
/** Then positions can be rough. */
const isSaver = () => gpsMode() === 'saver' && !inView();
/** How far apart the points of the track are, in metres. */
const step = () => kind().apart * (inView() ? Math.min(GPS_MODES.normal.distance, GPS_MODES[gpsMode()].distance) : GPS_MODES[gpsMode()].distance);

const SEEN = 5; // m
/** The map shows this instead of the end of the track. Smaller steps are not worth drawing the map again. */
function showPosition(fix?: Fix) {
  if (!fix || !inView() || !isRecording() || fix.accuracy === null || fix.accuracy < 0 || fix.accuracy > GPS_MODES.normal.maxAccuracy) return;
  const { here } = getMap();
  if (!here || distance(here, fix) >= SEEN) setMap({ here: { lat: fix.lat, lng: fix.lng } });
}

/** How much the battery loses in an hour, or null if that is not known yet. */
export const batteryUse = (hikeId: string) => drain(powerLog(hikeId))?.perHour ?? null;

async function toFixes(locations: Location.LocationObject[], single = false): Promise<Fix[]> {
  const heights = await toSeaLevel(locations.map((l) => l.coords), single);
  const baro = await barometerAt(locations.map((l) => l.timestamp));
  return locations.map(({ coords, timestamp }, i) => ({
    lat: coords.latitude,
    lng: coords.longitude,
    ele: heights[i],
    accuracy: coords.accuracy,
    speed: coords.speed,
    t: timestamp,
    baro: baro[i],
  }));
}

/** Returns how many of them became points of the track. `exact`: GPS was asked for this position, whatever the mode is. */
function save(news: Fix[], exact = false): number {
  if (isRecording()) followFixes(news);
  const isRough = (f: Fix) => isSaver() || f.t < saverEnd;
  const limit = (f: Fix) => GPS_MODES[isRough(f) ? 'saver' : 'normal'].maxAccuracy;
  // Whatever the phone says about them, heights without GPS can be more than 100 m off.
  const known = news.map((f) => (isRough(f) && !exact ? { ...f, ele: null } : f));
  const { fastest } = kind();
  return store.addFixes(known, (fix, start, previous) => accept(fix, start, previous, limit(fix), fastest));
}

/** Asks for as little GPS as is needed right now. Runs when points arrive, so it wakes nothing extra. */
async function adapt() {
  if (!CAN_ADAPT || !isRecording()) return;
  await checkBattery();
  await adjust();
}

async function checkBattery() {
  saving = CAN_ADAPT && store.getSetting('autoSaver') !== 'off' && needsSaver(saving, await batteryLevel());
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
  save((await toFixes([result], true)).map((f) => ({ ...f, t: startTime(f.t, startedAt) })), true);
}

/** iOS drops batched points it has not handed over yet, so this at least stores where the hike really ended. */
const saveLastPoint = () => saveCurrentPosition(4000);

/**
 * Someone who locks the phone and stands still gets no new position, because the next one only comes after some metres of walking. The
 * first answer is often late or too rough, above all near buildings. So the phone is asked until one is good enough, but not for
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
  rests.wait();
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
  await inTurn(request);
}

/** How long points are collected with the screen off. With a route less, so that a wrong turn is noticed in time. */
const batchTime = () => (getNavigation() ? kind().watch : GPS_MODES[gpsMode()].batch);

/** As much GPS as is needed right now. */
function need(): Pick<Location.LocationTaskOptions, 'accuracy' | 'distanceInterval' | 'deferredUpdatesInterval'> {
  const mode = GPS_MODES[gpsMode()];
  // Without a distance, positions also come from someone who stands still.
  if (inView() || rests.gps() === 'look') return { accuracy: Math.max(mode.accuracy, GPS_MODES.normal.accuracy), deferredUpdatesInterval: 0 };
  // For 100 m, iOS mostly needs no GPS. Asking for nothing at all would end the recording, because iOS stops the app then.
  if (rests.gps() === 'off') return { accuracy: Location.Accuracy.Balanced, distanceInterval: 30, deferredUpdatesInterval: 0 };
  return { accuracy: mode.accuracy, distanceInterval: step(), deferredUpdatesInterval: batchTime() };
}

let turn: Promise<unknown> = Promise.resolve();
/** One change after the other, so that the last one is for what is needed last. */
function inTurn(work: () => Promise<void>) {
  const run = turn.then(work);
  turn = run.catch(() => {});
  return run;
}
const adjust = () => inTurn(async () => void (isRecording() && (await request())));

/** Does nothing if the phone already does what is needed. */
async function request() {
  if (!canRest()) rests.stop();
  const options: Location.LocationTaskOptions = {
    ...need(),
    activityType: Location.ActivityType.Fitness,
    // iOS can pause GPS by itself, but does not reliably start it again after a rest.
    pausesUpdatesAutomatically: false,
    // Keeps recording with the screen off, with "While Using the App" permission only.
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Recording',
      notificationBody: 'Your location is being recorded on this phone.',
    },
  };
  const before = asked;
  const now = { request: JSON.stringify(options), saver: isSaver(), resting: rests.isResting() };
  const isOff = rests.gps() === 'off' && !inView();
  // Also starts the barometer and the motion sensor.
  if (now.resting !== before?.resting) await startSession(now.resting);
  if (now.request !== before?.request) {
    if (before?.saver && !now.saver) saverEnd = Date.now();
    if (isOff) dark = { from: Date.now(), to: Infinity };
    await Location.startLocationUpdatesAsync(TASK, options);
    if (!isOff) dark.to = Math.min(dark.to, Date.now());
  }
  asked = now;
}

/** The sport that a tap on the circle starts: the one from the last time. */
export const lastSport = (): Sport => toSport(store.getSetting('sport'));

/** Applies a changed GPS mode, a new route or another sport to the running recording. */
export async function updateGps() {
  if (!isRecording()) return;
  if (!CAN_ADAPT && AppState.currentState !== 'active') return;
  await checkBattery();
  await adjust();
  await log();
}

const stopUpdates = () =>
  inTurn(async () => {
    rests.stop();
    asked = null;
    setMap({ here: null });
    if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK);
    await stopSession();
  });

export async function startHike(sport = lastSport()) {
  await checkBattery();
  await startUpdates();
  const now = Date.now();
  store.setSetting('sport', sport);
  store.startHike(unnamed(now, SPORTS[sport].name), now, await batteryLevel(), sport);
  passed = null;
  // Only now it is known what the person does.
  await adjust();
  await log('start');
  findFirstPoint();
}

/** For whoever started the wrong one. */
export async function changeSport(sport: Sport) {
  const hike = store.activeHike();
  if (!hike) return;
  store.setSetting('sport', sport);
  store.setSport(hike.id, sport);
  await updateGps();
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
  passed = null;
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
  } else if (CAN_ADAPT) {
    await adjust();
  }
}
