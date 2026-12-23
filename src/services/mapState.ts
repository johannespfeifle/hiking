import { useSyncExternalStore } from 'react';
import type { PlanPoints } from '../lib/days';
import type { MapStop } from '../lib/stops';
import type { Article } from '../lib/wikipedia';

/** What the map tab currently shows. Lives outside React so that other screens can set it. */
export interface MapState {
  plan: ({ routeId: string | null } & PlanPoints) | null;
  shown: { type: 'route' | 'hike'; id: string } | null;
  selectedPlace: string | null;
  /** A long-pressed or searched spot, one from Wikipedia, or a stop, that is not saved yet. */
  candidate: { lat: number; lng: number; name: string; article?: Article; stop?: MapStop } | null;
  /** Keep the map centred on the current location. This is what turns GPS on. */
  follow: boolean;
  /** During a recording the map is replaced by a black screen, unless the person asks for it. */
  mapWhileRecording: boolean;
  /** Points the camera should move to, once. */
  focus: { lat: number; lng: number }[] | null;
}

let state: MapState = {
  plan: null,
  shown: null,
  selectedPlace: null,
  candidate: null,
  follow: false,
  mapWhileRecording: false,
  focus: null,
};
const listeners = new Set<() => void>();

export function setMap(patch: Partial<MapState>) {
  state = { ...state, ...patch };
  // Whoever moves the camera wants to see the map.
  if (patch.focus) state = { ...state, mapWhileRecording: true, follow: false };
  listeners.forEach((l) => l());
}

export const getMap = () => state;

export const useMapState = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => state,
  );
