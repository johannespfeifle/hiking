import { formatDate, formatDuration, formatTime } from './format';

/** What a hike may take of the battery in an hour, whatever else the phone does meanwhile: half of it in 8 hours. */
const GOAL = 0.5 / 8;

/** What the phone does from `t` on during a recording. It holds no positions. */
export interface PowerEntry {
  t: number;
  /** "start", "pause", "resume", "restart", "end", or "missed": GPS found out that a rest was over, not the motion sensor. Empty if only something below changed. */
  event: string;
  /** From 0 to 1, or null if unknown. Since iOS 17, iPhones mostly tell apps only steps of 5 %. */
  level: number | null;
  charging: boolean;
  lowPower: boolean;
  /** Off means that the phone is locked or shows another app. Which of both is only known when GPS wakes the app the next time. */
  screen: 'map' | 'numbers' | 'locked' | 'other' | 'off';
  /** Live means that the app is open and gets every position. The three in the middle are from before 1 January 2027, when GPS could be rougher. */
  gps: 'live' | 'exact' | 'saver' | 'normal' | 'detail' | 'rest' | 'off';
  /** The chosen map, and how many layers are on top of it. */
  map: string;
  /** Since the entry before: how often GPS woke the app, and how many positions came. */
  wakes: number;
  fixes: number;
  /** How many of these became points of the track. Missing in logs from before 31 December 2026, like the next one. */
  kept?: number;
  /** How exact the phone said they are, in metres. The middle one, or null without any. */
  accuracy?: number | null;
}

/** The middle one of some numbers, rounded. */
export const middle = (values: number[]): number | null =>
  values.length === 0 ? null : Math.round([...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]);

/** Without any change, one entry in this time shows that the app is still there. */
const QUIET = 5 * 60_000;
const STATE = ['level', 'charging', 'lowPower', 'screen', 'gps', 'map'] as const;

export const isNews = (before: PowerEntry, now: PowerEntry) =>
  now.event !== '' || now.t - before.t >= QUIET || STATE.some((key) => before[key] !== now[key]);

/**
 * How much the battery lost in an hour, from the moment it reached one step to the moment it reached the last one. That is far more
 * exact than the levels at the start and the end, which can both be wrong by a step. Null if it was charged meanwhile, or fell less than twice.
 */
export function drain(log: PowerEntry[]): { perHour: number; from: number; to: number } | null {
  const known = log.filter((e) => e.level !== null);
  const steps = known.filter((e, i) => i > 0 && e.level !== known[i - 1].level);
  if (steps.length < 2) return null;
  const [from, to] = [steps[0], steps[steps.length - 1]];
  const between = known.filter((e) => e.t >= from.t && e.t <= to.t);
  if (between.some((e, i) => e.charging || (i > 0 && e.level! > between[i - 1].level!))) return null;
  return { perHour: ((from.level! - to.level!) * 100) / ((to.t - from.t) / 3600000), from: from.t, to: to.t };
}

/** How long each value lasted, the longest first. Every entry counts until the next one. */
function times<K extends 'screen' | 'gps'>(log: PowerEntry[], key: K): [PowerEntry[K], number][] {
  const sums = new Map<PowerEntry[K], number>();
  log.slice(1).forEach((e, i) => {
    const value = log[i][key] === 'off' && (e[key] === 'locked' || e[key] === 'other') ? e[key] : log[i][key];
    sums.set(value, (sums.get(value) ?? 0) + e.t - log[i].t);
  });
  return [...sums].sort((a, b) => b[1] - a[1]);
}

const SCREEN = {
  map: 'Map in view', numbers: 'Only numbers in view', locked: 'Phone locked', other: 'Another app in front', off: 'Phone locked or another app',
};
const GPS = {
  live: 'Every position, while the app was open', exact: 'Exact', saver: 'Saver', normal: 'Normal', detail: 'Detailed', rest: 'Off while you stood still, with a look every minute', off: 'Off, paused',
};
const percent = (level: number | null) => (level === null ? 'unknown' : `${Math.round(level * 100)} %`);
const seconds = (t: number) => {
  const d = new Date(t);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
};

/** A file for people: what matters first, then every entry as a table that a spreadsheet can read. `about`: the app and the phone. */
export function batteryText(name: string, about: string, log: PowerEntry[]): string {
  const first = log[0];
  const last = log.at(-1)!;
  const rate = drain(log);
  const wakes = log.reduce((sum, e) => sum + e.wakes, 0);
  const fixes = log.reduce((sum, e) => sum + e.fixes, 0);
  const kept = log.every((e) => e.kept !== undefined) ? `, ${log.reduce((sum, e) => sum + e.kept!, 0)} of them good enough for the track` : '';
  return [
    `Battery log: ${name}`,
    about,
    '',
    `${formatDate(first.t)}, ${formatTime(first.t)} to ${formatTime(last.t)} (${formatDuration(last.t - first.t)})`,
    `Battery: ${percent(first.level)} to ${percent(last.level)}`,
    rate
      ? `Use: ${rate.perHour.toFixed(1)} % per hour, measured from ${formatTime(rate.from)} to ${formatTime(rate.to)}`
      : 'Use per hour: unknown, because the battery was charged or fell by less than two steps',
    `Goal: at most ${(GOAL * 100).toFixed(1)} % per hour, which is half of the battery in 8 hours`,
    '',
    'Screen',
    ...times(log, 'screen').map(([key, ms]) => `  ${SCREEN[key]}: ${formatDuration(ms)}`),
    'GPS',
    ...times(log, 'gps').map(([key, ms]) => `  ${GPS[key]}: ${formatDuration(ms)}`),
    `  It woke the app ${wakes} times and brought ${fixes} positions${kept}`,
    '',
    'time,battery,charging,low power,screen,gps,map,wakes,positions,in the track,exact to metres,event',
    ...log.map((e) =>
      [
        seconds(e.t), e.level === null ? '' : Math.round(e.level * 100), e.charging ? 'yes' : '', e.lowPower ? 'yes' : '',
        e.screen, e.gps, e.map, e.wakes, e.fixes, e.kept ?? '', e.accuracy ?? '', e.event,
      ].join(','),
    ),
    '',
  ].join('\n');
}
