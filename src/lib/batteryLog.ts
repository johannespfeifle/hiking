import { formatDate, formatDuration, formatTime } from './format';

/** What a hike may take of the battery in an hour, whatever else the phone does meanwhile. */
const GOAL = 0.05;

/** What the app itself used since it was started, and the mobile network, which is empty without any. What the phone does not know is missing. */
export interface Usage {
  seconds: number;
  wakeups: number;
  joules?: number;
  /** So many seconds, the graphics chip worked for the app. */
  graphics?: number;
  /** So often, the map asked whether a saved tile is still the same, and the phone answered itself. */
  answered?: number;
  /** Bytes that the whole phone sent and received over the mobile network, whichever app it was. */
  mobile?: number;
  network: string;
}
export interface PhoneState extends Usage {
  /** From 0 to 1, in steps of 1 %. */
  battery?: number;
  /** Of the screen, from 0 to 1. */
  brightness?: number;
}

/** What the phone does from `t` on during a recording. It holds no positions. */
export interface PowerEntry {
  t: number;
  /** "start", "pause", "resume", "restart", "end", or "missed": GPS found out that a rest was over, not the motion sensor. Empty if only something below changed. */
  event: string;
  /** From 0 to 1, or null if unknown. In steps of 5 % in logs from before 2 January 2027, and if the iPhone does not tell more. */
  level: number | null;
  charging: boolean;
  lowPower: boolean;
  /** Off means that the phone is locked or shows another app. Which of both is only known when GPS wakes the app the next time. */
  screen: 'map' | 'numbers' | 'locked' | 'other' | 'off';
  /** All but "exact" and "off" are from before 1 January 2027, when there were several ways to record. */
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
  /** What the app used since the entry before, and the network now. Null on phones that do not tell. Missing in logs from before 1 January 2027. */
  used?: Usage | null;
  /** Of the screen, from 0 to 1, while the app is in view. */
  brightness?: number;
}

/** Between two moments. The counters of the app start again when it does, the one of the whole phone goes on. */
export function usedSince(before: Usage | null, now: Usage | null): Usage | null {
  if (!now) return null;
  const old = before && now.seconds >= before.seconds ? before : null;
  const since = (key: 'joules' | 'graphics' | 'answered') => (now[key] === undefined ? undefined : now[key] - (old?.[key] ?? 0));
  const mobile = now.mobile! >= before?.mobile! ? now.mobile! - before!.mobile! : undefined;
  return {
    seconds: now.seconds - (old?.seconds ?? 0), wakeups: now.wakeups - (old?.wakeups ?? 0),
    joules: since('joules'), graphics: since('graphics'), answered: since('answered'), mobile, network: now.network,
  };
}

/** The middle one of some numbers, rounded. */
export const middle = (values: number[]): number | null =>
  values.length === 0 ? null : Math.round([...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]);

/** Without any change, one entry in this time shows that the app is still there. */
const QUIET = 5 * 60_000;
const STATE = ['level', 'charging', 'lowPower', 'screen', 'gps', 'map'] as const;

export const isNews = (before: PowerEntry, now: PowerEntry) =>
  now.event !== '' || now.t - before.t >= QUIET || before.used?.network !== now.used?.network || STATE.some((key) => before[key] !== now[key]);

/** So much of the battery or of the time has to be between two steps. Otherwise, they say more about the moment of the steps than about the hike. */
const FELL = 0.05;
const LONG = 30 * 60_000;

/**
 * How much the battery lost in an hour, from the moment it reached one step to the moment it reached the last one. That is far more
 * exact than the levels at the start and the end, which can both be wrong by a step. Null if it was charged meanwhile, or has not fallen enough.
 */
export function drain(log: PowerEntry[]): { perHour: number; from: number; to: number } | null {
  const known = log.filter((e) => e.level !== null);
  const steps = known.filter((e, i) => i > 0 && e.level !== known[i - 1].level);
  if (steps.length < 2) return null;
  const [from, to] = [steps[0], steps[steps.length - 1]];
  const fell = Math.round((from.level! - to.level!) * 100) / 100;
  if (fell < FELL && to.t - from.t < LONG) return null;
  const between = known.filter((e) => e.t >= from.t && e.t <= to.t);
  if (between.some((e, i) => e.charging || (i > 0 && e.level! > between[i - 1].level!))) return null;
  return { perHour: (fell * 100) / ((to.t - from.t) / 3600000), from: from.t, to: to.t };
}

/** From each entry to the next one. What is counted in between is in the next one, and so is what "off" was. */
const spans = (log: PowerEntry[]) =>
  log.slice(1).map((to, i) => {
    const from = log[i];
    const screen = from.screen === 'off' && (to.screen === 'locked' || to.screen === 'other') ? to.screen : from.screen;
    return { from, to, screen, ms: to.t - from.t, used: to.used ?? null };
  });
type Span = ReturnType<typeof spans>[number];

/** Adds up a number for each name, the largest first. */
function sums<T>(log: PowerEntry[], name: (s: Span) => T | '', of: (s: Span) => number): [T, number][] {
  const all = new Map<T, number>();
  for (const span of spans(log)) {
    const key = name(span);
    if (key) all.set(key, (all.get(key) ?? 0) + of(span));
  }
  return [...all].sort((a, b) => b[1] - a[1]);
}

const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
/** How long the screen showed what, and what that took. Of a battery in steps of 5 %, nobody could say that. */
function screenText(log: PowerEntry[]): string[] {
  const isFine = log.some((e) => e.level !== null && Math.round(e.level * 100) % 5 !== 0);
  const screen = (s: Span) => s.screen;
  const fell = new Map(sums(log, screen, ({ from, to }) => Math.max(0, (from.level ?? 0) - (to.level ?? from.level ?? 0)) * 100));
  const mobile = new Map(sums(log, screen, ({ used }) => used?.mobile ?? 0));
  const knowsMobile = log.some((e) => e.used?.mobile !== undefined);
  return sums(log, screen, ({ ms }) => ms).map(([key, ms]) =>
    [
      `  ${SCREEN[key]}: ${formatDuration(ms)}`, ...(isFine ? [`${fell.get(key)!.toFixed(0)} % of the battery`] : []),
      ...(knowsMobile ? [`${megabytes(mobile.get(key)!)} of mobile data`] : []),
    ].join(', '),
  );
}

/** Apple's names are like CTRadioAccessTechnologyLTE. */
const networkName = (used: PowerEntry['used']) => (!used ? '' : used.network.replace('CTRadioAccessTechnology', '') || 'none');

/** In joules. An iPhone holds about 13 Wh, some models less and some more. */
const BATTERY = 13 * 3600;
/** What the app itself did, without GPS and the screen, which iOS does not tell. */
function usedText(log: PowerEntry[]): string[] {
  const all = spans(log).flatMap(({ used }) => used ?? []);
  if (all.length === 0) return [];
  const sum = (of: (u: Usage) => number) => all.reduce((n, u) => n + of(u), 0);
  const joules = sum((u) => u.joules ?? 0);
  const graphics = sum((u) => u.graphics ?? 0);
  const lit = spans(log).filter(({ from }) => from.brightness !== undefined);
  const time = lit.reduce((n, { ms }) => n + ms, 0);
  return [
    'The app itself, without GPS and the screen',
    `  It computed for ${sum((u) => u.seconds).toFixed(0)} s, and was woken up ${sum((u) => u.wakeups)} times`,
    ...(joules > 0 ? [`  That took about ${((joules / BATTERY) * 100).toFixed(2)} % of a battery`] : []),
    ...(graphics > 0 ? [`  The graphics chip worked for it for ${graphics.toFixed(0)} s`] : []),
    ...(all.some((u) => u.answered !== undefined) ? [`  The map asked ${sum((u) => u.answered ?? 0)} times for something that the phone had already, without waking the mobile radio`] : []),
    ...(time > 0 ? [`Brightness of the screen: ${(lit.reduce((n, { from, ms }) => n + from.brightness! * ms, 0) / time * 100).toFixed(0)} %`] : []),
    'Mobile network',
    ...sums(log, ({ from }) => networkName(from.used), ({ ms }) => ms).map(([name, ms]) => `  ${name}: ${formatDuration(ms)}`),
  ];
}

const SCREEN = {
  map: 'Map in view', numbers: 'Only numbers in view', locked: 'Phone locked', other: 'Another app in front', off: 'Phone locked or another app',
};
const GPS = {
  live: 'Every position, while the app was open', exact: 'As exact as possible', saver: 'Saver', normal: 'Normal', detail: 'Detailed', rest: 'Off while you stood still, with a look every minute', off: 'Off, paused',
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
      : 'Use per hour: unknown, because the battery was charged or has not fallen enough yet',
    `Goal: at most ${GOAL * 100} % per hour`,
    '',
    'Screen',
    ...screenText(log),
    'GPS',
    ...sums(log, ({ from }) => from.gps, ({ ms }) => ms).map(([key, ms]) => `  ${GPS[key]}: ${formatDuration(ms)}`),
    `  It woke the app ${wakes} times and brought ${fixes} positions${kept}`,
    ...usedText(log),
    '',
    'time,battery,charging,low power,screen,gps,map,wakes,positions,in the track,exact to metres,network,seconds computed,woken up,joules,graphics seconds,answered for the map,mobile KB,brightness,event',
    ...log.map((e) =>
      [
        seconds(e.t), e.level === null ? '' : Math.round(e.level * 100), e.charging ? 'yes' : '', e.lowPower ? 'yes' : '',
        e.screen, e.gps, e.map, e.wakes, e.fixes, e.kept ?? '', e.accuracy ?? '',
        networkName(e.used), e.used?.seconds.toFixed(1) ?? '', e.used?.wakeups ?? '', e.used?.joules?.toFixed(2) ?? '', e.used?.graphics?.toFixed(1) ?? '',
        e.used?.answered ?? '', e.used?.mobile === undefined ? '' : Math.round(e.used.mobile / 1000), e.brightness === undefined ? '' : Math.round(e.brightness * 100), e.event,
      ].join(','),
    ),
    '',
  ].join('\n');
}
