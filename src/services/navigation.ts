import { store } from '../data';
import { dayPoints } from '../lib/days';
import { formatDistance } from '../lib/format';
import type { Fix } from '../lib/geo';
import { advance, compass, prepareLine, replay, type NavLine, type NavState } from '../lib/nav';
import type { Pt, TrackPoint } from '../lib/types';
import { notify } from './notify';

export type Target =
  /** `day` counts from 0. Null means the whole route. */
  | { type: 'route'; id: string; day: number | null; reverse: boolean }
  /** The way back along the walked track, up to its point `until`. */
  | { type: 'back'; id: string; until: number };

export interface Navigation {
  target: Target;
  name: string;
  line: NavLine;
  state: NavState;
}

const KEY = 'navigation';
const MAX_ACCURACY = 150; // m

/** `since` is the last recorded point before the start. Only later ones were walked along this line. */
type Stored = Target & { since?: number };
/** `repeat` is set after a restart away from the route, to alert the person once more. `version` is when the route last changed. */
type Loaded = Navigation & { key: string; version: number | null; repeat: boolean };
let current: Loaded | null = null;
let lastFix = 0;

function load(target: Target): { name: string; points: Pt[] } | null {
  if (target.type === 'back') {
    const points = store.hikePoints(target.id).filter((p) => p.id <= target.until);
    return { name: 'Way back', points: points.reverse() };
  }
  const route = store.getRoute(target.id);
  if (!route) return null;
  const days = dayPoints(route.points, route.days);
  // A changed route can have fewer days.
  const day = target.day === null ? undefined : days[target.day];
  const points = day ?? route.points;
  return {
    name: day ? `${route.name}, day ${target.day! + 1}` : route.name,
    points: target.reverse ? [...points].reverse() : points,
  };
}

function recorded(): TrackPoint[] {
  const hike = store.activeHike();
  return hike ? store.hikePoints(hike.id) : [];
}

/** The running navigation, or null. It is stored, so it survives a restart of the app. */
export function getNavigation(): Loaded | null {
  const key = store.getSetting(KEY);
  if (!key) return (current = null);
  const target: Stored = current?.key === key ? current.target : JSON.parse(key);
  const version = target.type === 'route' ? store.routeTime(target.id) : 0;
  // A route can be changed on the way. If another device deleted it, the line that is known still helps.
  if (current?.key === key && (current.version === version || version === null)) return current;
  const loaded = load(target);
  const line = loaded && prepareLine(loaded.points);
  if (!line || line.points.length < 2) return (current = null);
  const walked = recorded().filter((p) => p.id > (target.since ?? 0));
  lastFix = walked.at(-1)?.t ?? 0;
  const state = replay(line, walked);
  return (current = { target, name: loaded!.name, line, state, key, version, repeat: state.off });
}

/** True if this route is being followed right now. */
export const isFollowed = (routeId: string) => {
  const target = store.activeHike() && getNavigation()?.target;
  return target?.type === 'route' && target.id === routeId;
};

export function setNavigation(target: Target | null) {
  current = null;
  lastFix = 0;
  const stored: Stored | null = target && { ...target, since: recorded().at(-1)?.id ?? 0 };
  store.setSetting(KEY, stored ? JSON.stringify(stored) : '');
}

/**
 * Compares new positions with the route. Runs in the same moment in which the phone hands over
 * positions anyway, so watching the route costs no extra wake-up.
 */
export function followFixes(fixes: Fix[]) {
  const nav = getNavigation();
  if (!nav) return;
  for (const fix of fixes) {
    if (fix.accuracy === null || fix.accuracy < 0 || fix.accuracy > MAX_ACCURACY || fix.t <= lastFix) continue;
    lastFix = fix.t;
    const { state, event: change } = advance(nav.line, nav.state, fix);
    const event = nav.repeat && state.off ? 'off' : change;
    nav.state = state;
    nav.repeat = false;
    if (!event) continue;
    const [title, body] = {
      off: ['You left the route', `It is ${formatDistance(state.offset)} to the ${compass(state.back)}.`],
      back: ['Back on the route', `${formatDistance(nav.line.at[nav.line.at.length - 1] - state.progress)} to go.`],
      arrived: ['You have arrived', nav.name],
    }[event];
    notify(title, body).catch((e) => console.warn('No notification:', e));
  }
}
