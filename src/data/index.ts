import * as Crypto from 'expo-crypto';
import { useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { db } from './db';
import type { TrackPoint } from '../lib/types';
import { createStore, migrate, type Store } from './store';

migrate(db);

/** Counts every change except new GPS points. */
let version = 0;
/** Counts every change. */
let trackVersion = 0;
let stale = false;
const listeners = new Set<() => void>();
const redraw = () => listeners.forEach((l) => l());

// Saves battery: with the screen off, GPS points are stored but nothing is redrawn.
AppState.addEventListener('change', (state) => {
  if (state !== 'active' || !stale) return;
  stale = false;
  redraw();
});

export const store = createStore(db, () => Crypto.randomUUID(), (onlyPoints) => {
  trackVersion++;
  if (!onlyPoints) version++;
  if (AppState.currentState === 'background') stale = true;
  else redraw();
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/**
 * Reads from the database and reads again after every change. `key` names what `read` depends on.
 * New GPS points are the exception, since they come every few seconds: only `useTrack` reads those.
 */
export function useStore<T>(read: (s: Store) => T, key = ''): T {
  const v = useSyncExternalStore(subscribe, () => version);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => read(store), [v, key]);
}

/** The points of a hike, also while it is being recorded. */
export function useTrack(hikeId: string): TrackPoint[] {
  const v = useSyncExternalStore(subscribe, () => trackVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => store.track(hikeId), [v, hikeId]);
}
