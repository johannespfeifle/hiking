import * as Crypto from 'expo-crypto';
import { useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { db } from './db';
import { createStore, migrate, type Store } from './store';

migrate(db);

let version = 0;
let stale = false;
const listeners = new Set<() => void>();

function notify() {
  version++;
  listeners.forEach((l) => l());
}

// Saves battery: with the screen off, GPS points are stored but nothing is redrawn.
AppState.addEventListener('change', (state) => {
  if (state !== 'active' || !stale) return;
  stale = false;
  notify();
});

export const store = createStore(db, () => Crypto.randomUUID(), () => {
  if (AppState.currentState === 'background') stale = true;
  else notify();
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Reads from the database and reads again after every change. `key` names what `read` depends on. */
export function useStore<T>(read: (s: Store) => T, key = ''): T {
  const v = useSyncExternalStore(subscribe, () => version);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => read(store), [v, key]);
}
