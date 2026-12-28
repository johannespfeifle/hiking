import { useStore } from '../data';
import { useMapState } from './mapState';
import { isDim, toBasemap } from './mapStyles';
import { canRecord } from './recording';

/** The color of the clock and the battery at the top, readable on what lies below them. Pages need it too, see _layout. */
export function useBarStyle(): 'light' | 'dark' {
  const { mapWhileRecording } = useMapState();
  const numbers = useStore((s) => canRecord && !!s.activeHike()) && !mapWhileRecording;
  const dim = isDim(useStore((s) => s.getSetting('dimMap')));
  const basemap = toBasemap(useStore((s) => s.getSetting('basemap')));
  return numbers || dim || basemap === 'satellite' || basemap === 'black' ? 'light' : 'dark';
}
