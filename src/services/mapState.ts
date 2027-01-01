import { useSyncExternalStore } from 'react';
import type { PlanPoints } from '../lib/days';
import type { MapStop } from '../lib/stops';
import type { NameSide } from '../lib/tiles';
import type { Sport } from '../lib/types';
import type { Article } from '../lib/wikipedia';

/** What the map currently shows. Lives outside React so that other screens can set it. */
export interface MapState {
  /** `sport` is missing in a plan for walking. */
  plan: ({ routeId: string | null; sport?: Sport | null } & PlanPoints) | null;
  shown: { type: 'route' | 'hike'; id: string } | null;
  selectedPlace: string | null;
  /** Where its name is. Above it, unless it was tapped near an edge of the screen. */
  nameSide: NameSide;
  /** A saved place that gets a new spot with the next tap on the map. */
  moving: string | null;
  /** The same for a point of the plan, by its position in the list. */
  movingPoint: number | null;
  /** A long-pressed or searched spot, one from Wikipedia, or a stop, that is not saved yet. */
  candidate: { lat: number; lng: number; name: string; /** What it is. */ detail?: string; article?: Article; stop?: MapStop } | null;
  /** Keep the map centred on the current location. This is what turns GPS on. */
  follow: boolean;
  /** Where the person is right now during a recording, if that is not the end of the track. Null while the app is closed, and in the browser. */
  here: { lat: number; lng: number } | null;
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
  nameSide: 'bottom',
  moving: null,
  movingPoint: null,
  candidate: null,
  follow: false,
  here: null,
  mapWhileRecording: true,
  focus: null,
  pageHeight: 600,
};
const listeners = new Set<() => void>();

export function setMap(patch: Partial<MapState>) {
  state = { ...state, ...(patch.selectedPlace && { nameSide: 'bottom' }), ...patch };
  if (patch.plan || patch.shown || patch.candidate || patch.selectedPlace) state = { ...state, moving: null, movingPoint: null };
  // Whoever moves the camera or chooses something on the map wants to see it.
  if (patch.plan || patch.candidate || patch.selectedPlace || patch.focus) state = { ...state, mapWhileRecording: true };
  if (patch.focus) state = { ...state, follow: false };
  listeners.forEach((l) => l());
}

export const getMap = () => state;

/** Switches between the map and the numbers. Following uses the positions of the recording, so it needs no GPS of its own. */
export const showRecording = (map = true) => setMap({ mapWhileRecording: map, follow: map });

export const useMapState = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => state,
  );
