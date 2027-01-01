import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import { AppState } from 'react-native';
import { store } from '../data';
import { drain } from '../lib/batteryLog';
import { distance, type Fix } from '../lib/geo';
import { unnamed } from '../lib/routeNames';
import { SPORTS, toSport } from '../lib/sports';
import type { Sport } from '../lib/types';
import { findWay } from '../lib/walked';
import { countWake, logPower, powerLog } from './batteryLog';
import { countSteps, isGpsOn, onFixes, startGps, stopGps, takeFixes } from './gps';
import { getMap, setMap } from './mapState';
import { followFixes, getNavigation, setNavigation } from './navigation';

/**
 * There is one way to record, and it is as simple as possible. GPS runs at its best from the start to the end. The phone collects the positions by
 * itself, and everything else sleeps. Now and then this here wakes up, keeps the positions of someone who moved, and goes back to sleep.
 */
export const canRecord = true;
/** So far apart are the points of a track, in metres. Where GPS is weak, `walked.ts` leaves some out. */
const STEP = 3;
/** So long, positions are collected with the screen off. If iOS ends the app, these are lost. */
const COLLECT = 120_000; // ms

const isRecording = () => store.activeHike()?.status === 'recording';
/** What is being recorded. */
const kind = () => SPORTS[toSport(store.activeHike()?.sport)];
const step = () => kind().apart * STEP;
let way = findWay(0);

let turn: Promise<unknown> = Promise.resolve();
/** One after the other, so that no position is taken twice or too late. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = turn.then(work);
  turn = run.catch(() => {});
  return run;
}

/** Takes in what the phone has collected. */
const takeIn = () =>
  inTurn(async () => {
    waiting = 0;
    // At the start, they wait until there is a recording.
    const fixes = isRecording() ? await takeFixes() : [];
    if (fixes.length === 0) return;
    followFixes(fixes);
    const points = await way(fixes, { step: step(), fastest: kind().fastest, steps: countSteps });
    store.addFixes(points);
    hasBegun ||= points.length > 0;
    showPosition(fixes.at(-1)!, points.at(-1));
    countWake(fixes, points.length);
    await log();
  });

/**
 * With the app open, each position would draw the map again. But on a map from further away, nobody sees such a short step. So it waits until
 * someone moved by so many points of the screen, or so many metres, because the numbers should go on as well.
 */
const VISIBLE = 4;
const LATEST = 12; // m
let onPoint = 0;
let waiting = 0;
let hasBegun = false;
const canWait = () => {
  const metres = getMap().mapWhileRecording ? Math.min(LATEST, VISIBLE * onPoint) : LATEST;
  return hasBegun && AppState.currentState !== 'background' && waiting * step() < metres;
};
onFixes(async () => {
  waiting++;
  if (!canWait()) await takeIn().catch((e) => console.warn('Could not store positions:', e));
});
/** The map tells how many metres one point of the screen is. */
export function setDetail(metres: number) {
  onPoint = metres;
  if (waiting > 0 && !canWait()) takeIn().catch((e) => console.warn('Could not store positions:', e));
}

/** For measuring what a hike costs. The app is awake for something else each time. */
const log = (event?: string, justLeft?: boolean) =>
  logPower(isRecording() ? 'exact' : 'off', event, justLeft).catch((e) => console.warn('Battery log:', e));

// Between the two, the app is only covered for a moment, for example by a message.
AppState.addEventListener('change', (state) => {
  if (state === 'inactive' || !isRecording()) return;
  // Next time, the track is newer than this.
  if (state === 'background' && getMap().here) setMap({ here: null });
  takeIn().then(() => log(undefined, state === 'background')).catch((e) => console.warn('Could not store positions:', e));
});

const ROUGH = 35; // m
const SEEN = 5;
/**
 * The person is at the end of the track, and the line is more exact than a single position. But right after a stop, it is not sure for a moment that
 * they go on. Then the map already shows where GPS says they are, and only the line waits. Smaller steps are not worth drawing it again.
 */
function showPosition(fix: Fix, point: Fix | undefined) {
  const { here } = getMap();
  if (point === fix) return void (here && setMap({ here: null }));
  if (AppState.currentState === 'background' || fix.accuracy === null || fix.accuracy > ROUGH || (fix.speed ?? -1) < 0) return;
  if (!here || distance(here, fix) >= SEEN) setMap({ here: { lat: fix.lat, lng: fix.lng } });
}

/** How much the battery loses in an hour, or null if that is not known yet. */
export const batteryUse = (hikeId: string) => drain(powerLog(hikeId))?.perHour ?? null;

const batteryLevel = async () => {
  const level = await Battery.getBatteryLevelAsync().catch(() => -1);
  return level >= 0 ? level : null;
};

async function checkPermission() {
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
}

/** With a route, positions are not collected for so long, because a wrong turn has to be noticed in time. */
const listen = () => startGps(step(), getNavigation() ? kind().watch : COLLECT, kind().workout);

/** The one from the last time, for whoever starts along a route without choosing one. */
export const lastSport = (): Sport => toSport(store.getSetting('sport'));

/** A new route or another sport changes how far apart the positions are, and how long they are collected. */
export async function updateGps() {
  if (!isRecording()) return;
  await listen();
  await log();
}

/** GPS has to start before the recording, because it can fail. */
async function begin(now: number, sport: Sport) {
  way = findWay(now);
  hasBegun = false;
  await startGps(SPORTS[sport].apart * STEP, COLLECT, SPORTS[sport].workout);
}

/** Now there is a recording, and it is known whether there is a route. */
async function goOn(event: string) {
  await listen();
  await log(event);
  await takeIn();
}

async function end() {
  await inTurn(stopGps);
  setMap({ here: null });
}

export async function startHike(sport = lastSport()) {
  await checkPermission();
  const now = Date.now();
  await begin(now, sport);
  store.setSetting('sport', sport);
  store.startHike(unnamed(now, SPORTS[sport].name), now, await batteryLevel(), sport);
  await goOn('start');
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
  await takeIn();
  store.pauseHike(id, Date.now());
  await log('pause');
  await end();
}

export async function resumeHike(id: string) {
  await checkPermission();
  const now = Date.now();
  await begin(now, toSport(store.getHike(id)?.sport));
  store.resumeHike(id, now);
  await goOn('resume');
}

export async function finishHike(id: string) {
  await takeIn();
  await log('end');
  store.finishHike(id, Date.now(), await batteryLevel());
  setNavigation(null);
  await end();
}

/** Whoever opens the app later than this is probably no longer on the way. */
const TOO_LATE = 2 * 3_600_000;

/** If iOS ended the app, the recording goes on after a gap as soon as someone opens it again. */
export async function recoverHike() {
  const hike = store.activeHike();
  if (hike?.status !== 'recording') return stopGps();
  // On Android, a service goes on without the app.
  if (await isGpsOn()) return void (way = findWay(hike.segmentStartedAt));
  const last = Math.max(hike.segmentStartedAt, store.hikePoints(hike.id).at(-1)?.t ?? 0);
  store.pauseHike(hike.id, last);
  await log('restart');
  if (Date.now() - last < TOO_LATE) await resumeHike(hike.id);
}
