import { useEffect, useMemo, useState } from 'react';
import { store, useStore } from '../data';
import { marksOf, withRoom } from '../lib/profile';
import type { LngLat, Pt } from '../lib/types';
import { nameOf, spotKey } from './names';

/** A point of a route on its profile. */
export interface Mark {
  /** From 0 to 1. */
  at: number;
  /** Only looked up for as many as there is room for. Null if not known. */
  name: string | null;
}

/** So close to each other, two names do not fit below a profile. */
const GAP = 0.22;
/** Someone who plans may tap again within that time. */
const PAUSE = 1500; // ms
type Names = Record<string, string>;
/** So that they are there without a connection too. */
const setting = (routeId: string) => `pointNames/${routeId}`;

/**
 * The points of a route along its line, with their names. `ready`: the line is there, so that nothing is asked while it still changes. The names of a saved
 * route are kept, `routeId` is null for a plan.
 */
export function usePointNames({ line, waypoints, overnight, routeId, ready }: {
  line: Pt[]; waypoints: LngLat[] | null; overnight: number[]; routeId: string | null; ready: boolean;
}): Mark[] {
  const at = useMemo(() => marksOf(waypoints ?? [], line), [waypoints, line]);
  const saved = useStore((s) => (routeId ? s.getSetting(setting(routeId)) : null), routeId ?? '');
  const [found, setFound] = useState<Names>({});
  const names: Names = useMemo(() => ({ ...(saved && (JSON.parse(saved) as Names)), ...found }), [saved, found]);
  const named = useMemo(
    () => new Map(withRoom(at, GAP, overnight).map((i) => [i, spotKey({ lng: waypoints![i][0], lat: waypoints![i][1] })])),
    [at, overnight, waypoints],
  );
  const missing = ready ? [...new Set(named.values())].filter((key) => !(key in names)).join(' ') : '';
  useEffect(() => {
    if (!missing) return;
    let stopped = false;
    const timer = setTimeout(async () => {
      const all: Names = {};
      try {
        for (const key of missing.split(' ')) {
          const [lat, lng] = key.split(',').map(Number);
          if (stopped) return;
          all[key] = (await nameOf({ lat, lng })) ?? '';
        }
      } catch {
        // Without a connection, the next visit tries again.
      }
      if (stopped || Object.keys(all).length === 0) return;
      setFound((now) => ({ ...now, ...all }));
      if (routeId) store.setSetting(setting(routeId), JSON.stringify({ ...JSON.parse(store.getSetting(setting(routeId)) ?? '{}'), ...all }));
    }, routeId ? 0 : PAUSE);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [missing, routeId]);
  return useMemo(
    () => at.flatMap((share, i) => (share === null ? [] : [{ at: share, name: names[named.get(i) ?? ''] || null }])),
    [at, named, names],
  );
}
