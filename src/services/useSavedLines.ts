import { useEffect, useMemo, useState } from 'react';
import { store, useStore } from '../data';
import { segments, simplify } from '../lib/geo';

export interface SavedLine {
  type: 'route' | 'hike';
  id: string;
  parts: { lat: number; lng: number }[][];
}

export const LINES = {
  plannedOnMap: { type: 'route', atFirst: 'on', name: 'Planned hikes', about: 'All hikes you planned. Tap one on the map to see more.' },
  walkedOnMap: { type: 'hike', atFirst: 'off', name: 'Recorded hikes', about: 'All hikes, runs and rides you recorded. Tap one on the map to see more.' },
} as const;
export type LineSetting = keyof typeof LINES;
export const useLineSetting = (key: LineSetting) => (useStore((s) => s.getSetting(key), key) ?? LINES[key].atFirst) === 'on';

/** Nobody sees a difference of a few metres next to so many other lines, and the map has much less to draw. */
const DETAIL = 4; // m
/** By name and last change, so that nothing is read twice. */
const known = new Map<string, SavedLine['parts']>();
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

const read = (type: SavedLine['type'], id: string) => {
  const parts = type === 'route' ? [store.getRoute(id)?.points ?? []] : segments(store.hikePoints(id));
  return parts.map((points) => simplify(points, DETAIL)).filter((points) => points.length > 1);
};

/** The planned and the walked hikes that are always on the map, if the person wants that. */
export function useSavedLines(): SavedLine[] {
  const planned = useLineSetting('plannedOnMap');
  const walked = useLineSetting('walkedOnMap');
  const wanted = useStore(
    (s) => [
      ...(planned ? s.changeTimes('routes').map((r) => `route/${r.id}/${r.updatedAt}`) : []),
      ...(walked ? s.changeTimes('hikes').map((h) => `hike/${h.id}/${h.updatedAt}`) : []),
    ].join('\n'),
    `${planned}/${walked}`,
  );
  const [ready, setReady] = useState('');
  useEffect(() => {
    let stopped = false;
    void (async () => {
      for (const key of wanted.split('\n')) {
        if (!key || known.has(key)) continue;
        // One after the other, so that the app stays usable meanwhile.
        await pause();
        if (stopped) return;
        const [type, id] = key.split('/');
        known.set(key, read(type as SavedLine['type'], id));
      }
      setReady(wanted);
    })();
    return () => {
      stopped = true;
    };
  }, [wanted]);
  // Changes only when all are read, so the map draws once.
  return useMemo(
    () =>
      ready.split('\n').filter(Boolean).map((key) => {
        const [type, id] = key.split('/');
        return { type: type as SavedLine['type'], id, parts: known.get(key) ?? [] };
      }),
    [ready],
  );
}
