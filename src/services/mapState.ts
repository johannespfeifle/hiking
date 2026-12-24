import { useSyncExternalStore } from 'react';
import { store } from '../data';
import type { PlanPoints } from '../lib/days';
import type { MapStop } from '../lib/stops';
import type { Article } from '../lib/wikipedia';

/** What the map currently shows. Lives outside React so that other screens can set it. */
export interface MapState {
  plan: ({ routeId: string | null } & PlanPoints) | null;
  shown: { type: 'route' | 'hike'; id: string } | null;
  selectedPlace: string | null;
  /** A long-pressed or searched spot, one from Wikipedia, or a stop, that is not saved yet. */
  candidate: { lat: number; lng: number; name: string; article?: Article; stop?: MapStop } | null;
  /** Keep the map centred on the current location. This is what turns GPS on. */
  follow: boolean;
  /** During a recording, a black screen with numbers can replace the map to save battery. */
  mapWhileRecording: boolean;
  /** Points the camera should move to, once. */
  focus: { lat: number; lng: number }[] | null;
  /** How tall the open page would like to be. Only on the phone, see useFit. */
  pageHeight: number;
}

let state: MapState = {
  plan: null,
  shown: null,
  selectedPlace: null,
  candidate: null,
  follow: false,
  mapWhileRecording: true,
  focus: null,
  pageHeight: 600,
};
const listeners = new Set<() => void>();

export function setMap(patch: Partial<MapState>) {
  state = { ...state, ...patch };
  // Whoever moves the camera wants to see the map.
  if (patch.focus) state = { ...state, mapWhileRecording: true, follow: false };
  listeners.forEach((l) => l());
}

export const getMap = () => state;

const VIEW = 'recordView';
/** Switches between the map and the numbers. The choice counts for the next recording too. */
export function chooseView(map: boolean) {
  store.setSetting(VIEW, map ? 'map' : 'numbers');
  setMap({ mapWhileRecording: map, follow: map });
}
/** When a recording starts, or the app starts during one. Following uses the recorded points, so it needs no GPS of its own. */
export function showRecording() {
  const map = store.getSetting(VIEW) !== 'numbers';
  setMap({ mapWhileRecording: map, follow: map });
}

export const useMapState = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => state,
  );
