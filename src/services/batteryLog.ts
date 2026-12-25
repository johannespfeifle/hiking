import * as Battery from 'expo-battery';
import { AppState } from 'react-native';
import { store } from '../data';
import { isNews, type PowerEntry } from '../lib/batteryLog';
import { getMap } from './mapState';
import { OVERLAYS, overlaySetting, toBasemap, type Overlay } from './mapStyles';

/** What was written last, and for which hike. */
let last: { hikeId: string; entry: PowerEntry } | null = null;
let wakes = 0;
let fixes = 0;

export function countWake(positions: number) {
  wakes++;
  fixes += positions;
}

function mapName() {
  const layers = (Object.keys(OVERLAYS) as Overlay[]).filter((key) => store.getSetting(overlaySetting(key)) === 'on').length;
  return toBasemap(store.getSetting('basemap')) + (layers ? `+${layers}` : '');
}

/** Writes down what the phone does during a recording. Only call it when the app is awake anyway: it must not cost what it measures. */
export async function logPower(gps: PowerEntry['gps'], event = '') {
  const hikeId = store.activeHike()?.id;
  if (!hikeId) return;
  const t = Date.now();
  const screen = AppState.currentState === 'background' ? 'off' : getMap().mapWhileRecording ? 'map' : 'numbers';
  const power = await Battery.getPowerStateAsync().catch(() => null);
  const level = power && power.batteryLevel >= 0 ? Math.round(power.batteryLevel * 100) / 100 : null;
  const charging = power?.batteryState === Battery.BatteryState.CHARGING || power?.batteryState === Battery.BatteryState.FULL;
  const entry: PowerEntry = { t, event, level, charging, lowPower: !!power?.lowPowerMode, screen, gps, map: mapName(), wakes, fixes };
  if (last?.hikeId === hikeId && !isNews(last.entry, entry)) return;
  store.addPower(hikeId, entry);
  last = { hikeId, entry };
  wakes = 0;
  fixes = 0;
}
