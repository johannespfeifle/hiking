import { router } from 'expo-router';
import { Alert } from '../components/alert';
import { attempt } from '../components/ui';
import { store } from '../data';
import type { PlanPoints } from '../lib/days';
import { planFromHere } from '../lib/nav';
import type { LngLat, Route } from '../lib/types';
import { getMap, setMap, showRecording, type MapState } from './mapState';
import { getNavigation, setNavigation, type Target } from './navigation';
import { allowNotifications } from './notify';
import { startHike, updateGps } from './recording';
import { reuseTrails } from './usePlannedRoute';

/** Back to the hike that is being recorded, with the route on the map. */
function goOn(id: string) {
  setMap({ shown: { type: 'route', id }, selectedPlace: null, candidate: null, plan: null });
  showRecording();
  router.dismissTo('/');
}

/** Guides along a route, and records a hike if that is not running yet. */
export const walk = (target: Target) =>
  attempt('Could not start', async () => {
    setNavigation(target);
    try {
      await allowNotifications();
      if (store.activeHike()) await updateGps();
      else await startHike(target.type === 'route' ? (store.getRoute(target.id)?.sport ?? undefined) : undefined);
    } catch (e) {
      setNavigation(null);
      throw e;
    }
    goOn(target.id);
  });

/** After the route that is being followed was changed. It is followed as it is now, see getNavigation. */
export const walkOn = (id: string) =>
  attempt('Could not go on', async () => {
    goOn(id);
    await updateGps();
  });

/** Puts a plan on the map. Asks before another one is lost. */
export function openAsPlan(plan: NonNullable<MapState['plan']>, focus: MapState['focus']) {
  const open = () => {
    setMap({ plan, shown: null, selectedPlace: null, candidate: null, focus });
    router.dismissTo('/');
  };
  const old = getMap().plan;
  if (!old?.waypoints.length) return open();
  Alert.alert('Replace the open plan?', 'There is an unsaved route on the map. It would be lost.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Replace', style: 'destructive', onPress: open },
  ]);
}

const spot = ([lng, lat]: LngLat) => ({ lng, lat });

export function editRoute(route: Route) {
  reuseTrails(route);
  openAsPlan({ routeId: route.id, sport: route.sport, waypoints: route.waypoints!, overnight: route.overnight }, route.points);
}

/** The route that is being followed, if its points can be changed. An imported one has none. */
export function changeable(): Route | null {
  const target = getNavigation()?.target;
  const route = target?.type === 'route' ? store.getRoute(target.id) : null;
  return route?.waypoints ? route : null;
}

/** Changes the route during a hike: the rest of the one that is being followed, or a new one that starts here. */
export function changeRoute(here: LngLat | null) {
  const nav = getNavigation();
  const route = changeable();
  if (!nav || !route || nav.target.type !== 'route') {
    return openAsPlan({ routeId: null, sport: store.activeHike()?.sport, waypoints: here ? [here] : [], overnight: [] }, here && [spot(here)]);
  }
  const { day, reverse } = nav.target;
  const { line, state } = nav;
  const last = route.waypoints!.length - 1;
  const old: PlanPoints = reverse
    ? { waypoints: [...route.waypoints!].reverse(), overnight: route.overnight.map((i) => last - i) }
    : { waypoints: route.waypoints!, overnight: route.overnight };
  if (!reverse) reuseTrails(route);
  const plan = here ? planFromHere(old, line, state, day, here) : old;
  const rest = line.points.filter((_, i) => line.at[i] >= state.progress);
  // The other way round, it becomes a route of its own. The saved one keeps its direction.
  openAsPlan({ routeId: reverse ? null : route.id, sport: route.sport, ...plan }, here ? [spot(here), ...rest] : rest);
}
