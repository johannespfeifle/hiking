import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { restMap } from './gps';
import { isSaving } from './offlineMaps';

/**
 * A recording keeps the app awake in a pocket, and the map with it. What the map could not load where the reception is poor, it would ask for again after
 * 1, 2, 4, 8 seconds and so on, each time over the mobile radio, although nobody looks. So it rests there, except while a map is being saved.
 * What it missed meanwhile, it would only ask for again after as long a time once more. So whoever comes back gets a new map then. Calls `onMissed`.
 */
export function restInPocket(onMissed: () => void): () => void {
  const subscription = AppState.addEventListener('change', async (state) => {
    // Between the two, the app is only covered for a moment, for example by a message.
    if (state === 'inactive' || (state === 'background' && isSaving())) return;
    const missed = await restMap(state === 'background').catch(() => false);
    if (missed && state === 'active') onMissed();
  });
  return () => {
    subscription.remove();
    restMap(false).catch(() => {});
  };
}

/** The `key` of the map. */
export function useMapRest(recording: boolean): number {
  const [round, setRound] = useState(0);
  useEffect(() => (recording ? restInPocket(() => setRound((n) => n + 1)) : undefined), [recording]);
  return round;
}
