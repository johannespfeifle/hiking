import { useEffect } from 'react';
import { store } from '../data';
import { setMap } from './mapState';

/** Moves the map to the hike whose page is open. Not during a recording, when the map follows the person or is off. */
export function useShowOnMap(type: 'route' | 'hike', id: string, points: { lat: number; lng: number }[]) {
  const ready = points.length > 0;
  useEffect(() => {
    if (ready && !store.activeHike()) setMap({ shown: { type, id }, selectedPlace: null, candidate: null, focus: points });
    // Only when the page opens. Later changes, such as heights, do not move the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, id, ready]);
}
