import { dayOf } from './routeNames';
import { SPORTS, timeFor, toSport } from './sports';
import type { Hike, Route } from './types';

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 100000 ? 1 : 0)} km`;
}

export function formatHeight(m: number | null): string {
  return m === null ? '–' : `${Math.round(m)} m`;
}

export function formatDuration(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

/** Hours and minutes like on a clock, so that two fit next to each other. */
const clock = (ms: number) => {
  const min = Math.floor(Math.max(0, ms) / 60000);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
};

type Walked = { time: number; distance: number; up: number | null };

/** Time, distance and climb of a recording so far. Along a route, each one with the total of the route: short, because all three share a line. */
export function walkedText(done: Walked, total: Walked | null): string[] {
  const km = (m: number, digits: number) => (m / 1000).toFixed(digits);
  if (!total) return [formatDuration(done.time), `${km(done.distance, done.distance < 10000 ? 2 : 1)} km`, `↑ ${formatHeight(done.up)}`];
  return [
    `${clock(done.time)}/${clock(total.time)}`,
    `${km(done.distance, 1)}/${km(total.distance, 1)} km`,
    total.up === null ? `↑ ${formatHeight(done.up)}` : `↑ ${Math.round(done.up ?? 0)}/${formatHeight(total.up)}`,
  ];
}

/** Says nothing for the first steps, where it would jump. */
export function formatSpeed(m: number, ms: number): string {
  return m < 50 || ms < 60_000 ? '–' : speedText(m / (ms / 1000));
}
/** From metres in a second. */
export const speedText = (speed: number) => `${(speed * 3.6).toFixed(1)} km/h`;

/** Minutes for a kilometre, the way runners say it. */
export function formatPace(m: number, ms: number): string {
  return m < 50 || ms < 60_000 ? '–' : paceText(m / (ms / 1000));
}
/** From metres in a second. Slower than an hour for a kilometre is no pace. */
export function paceText(speed: number): string {
  const s = Math.round(1000 / speed);
  if (s >= 3600) return '–';
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} /km`;
}

/** From the start to the end of a finished hike, with all breaks. */
export const totalMs = (h: Pick<Hike, 'startedAt' | 'endedAt'>) => (h.endedAt ?? h.startedAt) - h.startedAt;

/** The rest of `total`. Counted in the full minutes that formatDuration shows, so that the three always add up on the screen. */
export const pausedMs = (total: number, moving: number) =>
  Math.max(0, Math.floor(total / 60_000) - Math.floor(moving / 60_000)) * 60_000;

/** Battery drain of a hike. Null if unknown, or if the phone was charged on the way. */
export function formatBattery(start: number | null, end: number | null, elapsedMs: number): string | null {
  if (start === null || end === null || end > start) return null;
  const percent = (start - end) * 100;
  const hours = elapsedMs / 3600000;
  // Since iOS 17, iPhones mostly tell apps only steps of 5 %, so a rate is meaningless for short walks. See drain in lib/batteryLog.
  return hours < 3 ? `about ${Math.round(percent)} %` : `about ${Math.round(percent)} % (${Math.round(percent / hours)} %/h)`;
}

export function formatTime(t: number): string {
  return new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function formatDate(t: number): string {
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fileName(name: string): string {
  const safe = name
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .trim()
    .slice(0, 60);
  return safe || 'hike';
}

/** The most important numbers of a route in one line, next to its profile. For a run or a ride it says so first. */
export function routeText(r: Pick<Route, 'days' | 'distance' | 'ascent' | 'descent' | 'sport'>): string {
  const sport = toSport(r.sport);
  const time = r.days.length > 1 ? `${r.days.length} days` : formatDuration(timeFor(sport, r.distance, r.ascent, r.descent));
  return `${sport === 'hike' ? '' : `${SPORTS[sport].name}, `}${formatDistance(r.distance)}, ${formatHeight(r.ascent)} up, ${time}`;
}

/** The same for what was recorded. For a run or a ride it says so first, and the day unless that is in the name. */
export function hikeText(h: Pick<Hike, 'name' | 'sport' | 'startedAt' | 'endedAt' | 'distance' | 'ascent'>): string {
  const sport = toSport(h.sport);
  return [
    ...(sport === 'hike' ? [] : [SPORTS[sport].name]),
    ...(h.name.startsWith(dayOf(h.startedAt)) ? [] : [formatDate(h.startedAt)]),
    formatDistance(h.distance), `${formatHeight(h.ascent)} up`, formatDuration(totalMs(h)),
  ].join(', ');
}
