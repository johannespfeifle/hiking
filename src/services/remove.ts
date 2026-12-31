import { store } from '../data';
import { getMap, setMap } from './mapState';
import { isFollowed, setNavigation } from './navigation';
import { removeMap } from './offlineMaps';
import { updateGps } from './recording';

const hide = (id: string) => getMap().shown?.id === id && setMap({ shown: null });

export function deleteRoute(id: string) {
  if (isFollowed(id)) {
    setNavigation(null);
    updateGps().catch((e) => console.warn('GPS:', e));
  }
  hide(id);
  store.deleteRoute(id);
  removeMap(id).catch((e) => console.warn('Saved map:', e));
}

export function deleteHike(id: string) {
  hide(id);
  store.deleteHike(id);
}
