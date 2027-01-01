import * as Battery from 'expo-battery';
import { AppState } from 'react-native';
import { store } from '../data';
import { isNews, middle, usedSince, type PowerEntry, type Usage } from '../lib/batteryLog';
import { isLocked, usage } from './gps';
import { getMap } from './mapState';
import { OVERLAYS, overlaySetting, toBasemap, type Overlay } from './mapStyles';

/** The log of the hike that is being recorded, so that it is read only once. */
let known: { hikeId: string; log: PowerEntry[] } | null = null;
let wakes = 0;
let fixes = 0;
let kept = 0;
let accuracies: number[] = [];
/** At the last entry. */
let before: Usage | null = null;

export function powerLog(hikeId: string): PowerEntry[] {
  if (known?.hikeId !== hikeId) known = { hikeId, log: store.powerLog(hikeId) };
  return known.log;
}

/** `stored`: how many of the positions became points of the track. */
export function countWake(positions: { accuracy: number | null }[], stored: number) {
  wakes++;
  fixes += positions.length;
  kept += stored;
  for (const { accuracy } of positions) if (accuracy !== null && accuracy >= 0) accuracies.push(accuracy);
}

function mapName() {
  const layers = (Object.keys(OVERLAYS) as Overlay[]).filter((key) => store.getSetting(overlaySetting(key)) === 'on').length;
  return toBasemap(store.getSetting('basemap')) + (layers ? `+${layers}` : '');
}

/** The phone only knows that it is locked some seconds after the app has left the screen. */
async function screenNow(justLeft: boolean): Promise<PowerEntry['screen']> {
  if (AppState.currentState !== 'background') return getMap().mapWhileRecording ? 'map' : 'numbers';
  const locked = justLeft ? null : await isLocked().catch(() => null);
  return locked === null ? 'off' : locked ? 'locked' : 'other';
}

/** Writes down what the phone does during a recording. Only call it when the app is awake anyway: it must not cost what it measures. */
export async function logPower(gps: PowerEntry['gps'], event = '', justLeft = false) {
  const hikeId = store.activeHike()?.id;
  if (!hikeId) return;
  const t = Date.now();
  const power = await Battery.getPowerStateAsync().catch(() => null);
  const phone = await usage().catch(() => null);
  const screen = await screenNow(justLeft);
  // Since iOS 17, what Apple offers to apps has steps of 5 %.
  const battery = phone?.battery ?? power?.batteryLevel ?? -1;
  const level = battery >= 0 ? Math.round(battery * 100) / 100 : null;
  const brightness = phone?.brightness !== undefined && (screen === 'map' || screen === 'numbers') ? Math.round(phone.brightness * 100) / 100 : undefined;
  const charging = power?.batteryState === Battery.BatteryState.CHARGING || power?.batteryState === Battery.BatteryState.FULL;
  const accuracy = middle(accuracies);
  const used = usedSince(before, phone);
  const entry: PowerEntry = { t, event, level, charging, lowPower: !!power?.lowPowerMode, screen, gps, map: mapName(), wakes, fixes, kept, accuracy, used, brightness };
  const log = powerLog(hikeId);
  const last = log.at(-1);
  if (last && !isNews(last, entry)) return;
  store.addPower(hikeId, entry);
  known = { hikeId, log: [...log, entry] };
  before = phone;
  wakes = 0;
  fixes = 0;
  kept = 0;
  accuracies = [];
}
