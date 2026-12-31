import { useEffect, useState } from 'react';
import { store } from '../data';
import { profileOf, type Profile } from '../lib/profile';

/** Few enough for a picture as wide as a thumb. */
const STEPS = 48;
/** By name and last change, so that nothing is read twice. The points of a long hike are a lot to read, its profile is a few numbers. */
const known = new Map<string, Profile | null>();
let reading: Promise<unknown> = Promise.resolve();

/** One after the other, so that a list stays easy to scroll meanwhile. Skips what is no longer wanted. */
function read(key: string, wanted: () => boolean): Promise<void> {
  const next = reading.then(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (known.has(key) || !wanted()) return;
    const [type, id] = key.split('/');
    known.set(key, profileOf(type === 'route' ? (store.getRoute(id)?.points ?? []) : store.hikePoints(id), STEPS));
  });
  reading = next.catch((e) => console.warn('Profile:', e));
  return next;
}

/** The profile of an entry in a list, or null until it is there. */
export function useProfile(type: 'route' | 'hike', id: string, updatedAt: number): Profile | null {
  const key = `${type}/${id}/${updatedAt}`;
  const [got, setGot] = useState(() => ({ key, profile: known.get(key) ?? null }));
  useEffect(() => {
    let wanted = true;
    read(key, () => wanted).then(() => wanted && setGot({ key, profile: known.get(key) ?? null }), () => {});
    return () => {
      wanted = false;
    };
  }, [key]);
  return got.key === key ? got.profile : null;
}
