import { walkingTimeMs } from './geo';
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

/** The most important numbers of a route in one line. */
export function routeText(r: Pick<Route, 'days' | 'distance' | 'ascent' | 'descent'>): string {
  const length = `${formatDistance(r.distance)}, ${formatHeight(r.ascent)} up`;
  if (r.days.length > 1) return `${r.days.length} days, ${length}`;
  return `${length}, about ${formatDuration(walkingTimeMs(r.distance, r.ascent, r.descent))}`;
}

export function hikeText(h: Pick<Hike, 'startedAt' | 'distance' | 'ascent' | 'activeMs'>): string {
  return `${formatDate(h.startedAt)}, ${formatDistance(h.distance)}, ${formatHeight(h.ascent)} up, ${formatDuration(h.activeMs)}`;
}
