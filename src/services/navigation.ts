import { store } from '../data';
import { dayPoints } from '../lib/days';
import { formatDistance } from '../lib/format';
import type { Fix } from '../lib/geo';
import { advance, compass, prepareLine, START, type NavLine, type NavState } from '../lib/nav';
import type { Pt } from '../lib/types';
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

type Loaded = Navigation & { key: string };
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
  const points = target.day === null ? route.points : days[target.day];
  if (!points) return null;
  return {
    name: target.day === null ? route.name : `${route.name}, day ${target.day + 1}`,
    points: target.reverse ? [...points].reverse() : points,
  };
}

/** The running navigation, or null. It is stored, so it survives a restart of the app. */
export function getNavigation(): Loaded | null {
  const key = store.getSetting(KEY);
  if (!key) return (current = null);
  if (current?.key === key) return current;
  const target = JSON.parse(key) as Target;
  const loaded = load(target);
  const line = loaded && prepareLine(loaded.points);
  if (!line || line.points.length < 2) return (current = null);
  return (current = { target, name: loaded!.name, line, state: START, key });
}

export function setNavigation(target: Target | null) {
  current = null;
  lastFix = 0;
  store.setSetting(KEY, target ? JSON.stringify(target) : '');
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
    const { state, event } = advance(nav.line, nav.state, fix);
    nav.state = state;
    if (!event) continue;
    const [title, body] = {
      off: ['You left the route', `It is ${formatDistance(state.offset)} to the ${compass(state.back)}.`],
      back: ['Back on the route', `${formatDistance(nav.line.at[nav.line.at.length - 1] - state.progress)} to go.`],
      arrived: ['You have arrived', nav.name],
    }[event];
    notify(title, body).catch((e) => console.warn('No notification:', e));
  }
}
