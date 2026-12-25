import { useSyncExternalStore } from 'react';
import { store } from '../data';
import { NEAR, placeNumber, searchNames } from '../lib/googleMaps';
import { osmSearchUrl, readSureHit, type Spot } from '../lib/osmSearch';
import type { Place } from '../lib/types';
import { askOsm } from './osm';
import { BusyError } from './request';

export interface Progress { done: number; total: number; found: number }

let progress: Progress | null = null;
let stopped = false;
const listeners = new Set<() => void>();
function show(next: Progress | null) {
  progress = next;
  listeners.forEach((l) => l());
}

export const useSpotSearch = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => progress,
  );

export const stopSpotSearch = () => {
  stopped = true;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The connection often breaks for a moment, for example after the phone was locked. */
async function ask(url: string, tries = 3): Promise<unknown> {
  try {
    return await askOsm(url, 'The search');
  } catch (e) {
    if (tries === 1 || stopped) throw e;
    await wait(e instanceof BusyError ? Math.min(e.wait, 60_000) : 3000);
    return ask(url, tries - 1);
  }
}

async function lookUp(place: Place): Promise<Spot | null> {
  for (const name of searchNames(place.name)) {
    const at = readSureHit(await ask(osmSearchUrl(name, { ...place, within: NEAR }, 5)), place, NEAR);
    if (at) return at;
  }
  return null;
}

/** Looks up places that are only roughly known. Goes on while other pages are open, and saves now and then, so that little is lost. */
export async function findExactSpots() {
  if (progress) return;
  // The same place can be in several lists.
  const groups = new Map<string, Place[]>();
  for (const p of store.places()) {
    if (p.rough !== 1) continue;
    const key = placeNumber(p.link ?? '') ?? `${p.name}/${p.lat}/${p.lng}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const total = groups.size;
  let done = 0;
  let found = 0;
  let results: { place: Place; at: Spot | null }[] = [];
  const keep = () => {
    if (results.length > 0) store.setSpots(results.map(({ place, at }) => ({ id: place.id, from: place, at })));
    results = [];
  };
  stopped = false;
  show({ done, total, found });
  try {
    for (const places of groups.values()) {
      if (stopped) break;
      const at = await lookUp(places[0]);
      results.push(...places.map((place) => ({ place, at })));
      if (at) found++;
      show({ done: ++done, total, found });
      if (done % 20 === 0) keep();
    }
  } finally {
    keep();
    show(null);
  }
}
