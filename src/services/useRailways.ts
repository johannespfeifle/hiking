import { useCallback, useEffect, useState } from 'react';
import { RAILWAYS_UNTIL, railwayLines } from '../lib/railways';

const NOTHING: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
let known: GeoJSON.FeatureCollection | null = null;

/** The railway network for a look from far away. It comes with the app and is read once, when it is needed first. */
export function useRailways(on: boolean) {
  const [needed, setNeeded] = useState(false);
  const [railways, setRailways] = useState(known);
  /** To be called whenever the map has moved. */
  const look = useCallback((zoom: number) => {
    if (zoom < RAILWAYS_UNTIL) setNeeded(true);
  }, []);

  useEffect(() => {
    if (!on || !needed || known) return;
    // On the web this is a file of its own, so that nobody loads it without this layer.
    import('../../assets/railways.json')
      .then((file) => setRailways((known ??= railwayLines(file.default))))
      .catch((e) => console.warn('No railways:', e));
  }, [on, needed]);

  return { railways: (on && (railways ?? known)) || NOTHING, look };
}
