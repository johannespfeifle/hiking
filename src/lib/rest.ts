import { distance, isExact, isFromGps, MAX_ACCURACY, type Fix } from './geo';

/** What the motion sensor of the phone notices. `steps` only come during a rest, and may be few. */
export type Motion = 'walks' | 'stands' | 'steps';

/** Whoever stands still for this long rests. For less, GPS is not worth switching off. */
const STILL = 30_000;
/** During a rest, GPS looks this often if the person is still there. If the sensor misses the first steps, some 70 m are missing then. */
const LOOK = 60_000;
/** Without an exact position after this time, there is probably a roof. Then the next look can wait. */
const LOOK_TIME = 15_000;
const NO_GPS = 5 * 60_000;
/** Someone is gone when positions are further away than this and their own inaccuracy, for so long. */
const GONE = 15; // m
const SURE = 5000;
/** Under a roof, positions are often further off than the phone says. */
const ROUGH = 3;
/** When the sensor missed so often that the person walked on, GPS stays on until the next pause. */
const MISSES = 2;
/** It does not count if the sensor is only this late, or if the person rests again by then. Near rocks, GPS can be wrong for a moment. */
const LATE = 60_000;

interface Rest {
  since: number;
  at: Fix | null;
  /** GPS is on for a moment. */
  looks: boolean;
  /** When the last look began. */
  looked: number;
  /** Since when the positions are somewhere else. */
  gone: number | null;
  /** Before the first look has shown that the person really stands still, GPS never goes off. */
  isSure: boolean;
}

interface Phone {
  isReady: () => boolean;
  /** Asks for as much GPS as is needed now. */
  adjust: () => void;
  /** For the battery log. The app is awake then. */
  note: (event?: string) => void;
}

/**
 * GPS is off while the person stands still. The motion sensor notices that, and also the first steps after it. But GPS has the last word: it has to
 * confirm that nobody moves before it goes off, and once a minute after that. So a cable car is no rest, and a sensor that does not work costs little.
 */
export function watchRests({ isReady, adjust, note }: Phone) {
  /** Since when the sensor says so. Null if the person walks, or if it says nothing. */
  let stands: number | null = null;
  let rest: Rest | null = null;
  let misses = 0;
  let missedAt = 0;
  /** The last exact position. A rest has to be confirmed by another one next to it. */
  let last: Fix | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function after(ms: number, what: () => void) {
    clearTimeout(timer);
    timer = setTimeout(what, ms);
  }

  function wait() {
    if (rest) return;
    clearTimeout(timer);
    if (stands !== null) after(Math.max(0, stands + STILL - Date.now()), begin);
  }

  function begin() {
    if (rest || stands === null || (misses >= MISSES && Date.now() - missedAt >= LATE) || !isReady()) return;
    rest = { since: stands, at: last, looks: false, looked: 0, gone: null, isSure: false };
    look();
  }

  function look() {
    if (!rest) return;
    Object.assign(rest, { looks: true, looked: Date.now(), gone: null });
    after(LOOK_TIME, () => (rest?.gone ? miss() : stay(NO_GPS)));
    adjust();
  }

  /** Until the next look. */
  function stay(ms: number) {
    if (!rest) return;
    if (!rest.isSure) forgive();
    Object.assign(rest, { looks: false, isSure: true });
    after(ms, look);
    adjust();
    note();
  }

  function end(event?: string) {
    const isNews = rest?.isSure;
    rest = null;
    clearTimeout(timer);
    adjust();
    if (isNews) note(event);
  }

  /** GPS says that the person moves, the sensor does not. Then only its next change counts, for example in a cable car. */
  function miss() {
    const wasOff = rest?.isSure;
    stands = wasOff ? Date.now() : null;
    if (wasOff) {
      misses++;
      missedAt = Date.now();
    }
    end('missed');
    wait();
  }

  function forgive() {
    if (Date.now() - missedAt < LATE) misses--;
    missedAt = 0;
  }

  function check(fix: Fix) {
    if (isExact(fix)) last = fix;
    if (!rest || fix.accuracy === null || fix.accuracy < 0) return;
    // The last ones from before the rest are only handed over now.
    if (isExact(fix) && (!rest.at || fix.t <= rest.since)) rest.at = fix;
    if (!rest.at || fix.t <= rest.since) return;
    if (distance(rest.at, fix) > GONE + fix.accuracy * (isExact(fix) ? 1 : ROUGH)) {
      rest.gone ??= fix.t;
      if (fix.t - rest.gone >= SURE) miss();
      return;
    }
    rest.gone = null;
    if (isExact(fix) && rest.looks && fix.t >= rest.looked) stay(LOOK);
  }

  return {
    /** What a rest needs from GPS. */
    gps: (): 'on' | 'look' | 'off' => (!rest ? 'on' : rest.looks ? 'look' : 'off'),
    isResting: () => !!rest?.isSure,

    feel(motion: Motion) {
      if (motion === 'walks') {
        stands = null;
        forgive();
      }
      if (motion === 'stands') stands ??= Date.now();
      // Who only goes to the bench next to it soon rests again.
      if (motion === 'steps' && stands !== null) stands = Date.now();
      if (motion !== 'stands' && rest) end();
      wait();
    },

    /** Takes in positions from GPS. */
    see: (fixes: Fix[]) => fixes.forEach(check),

    /** The phone noticed without GPS that it may be somewhere else. */
    doubt() {
      if (rest && !rest.looks && Date.now() - rest.looked >= LOOK) look();
    },

    /** Rests are possible now, and the person may stand still already. */
    wait,

    stop() {
      clearTimeout(timer);
      rest = null;
      stands = null;
      misses = 0;
      missedAt = 0;
      last = null;
    },
  };
}

/** The motion sensor notices the first steps this late, or a bit sooner. */
const FIRST_STEPS = 10_000;
/** Whoever stands still again after this time only moved the phone, or went to the next table. */
const AGAIN = 30_000;

/**
 * Leaves out how GPS jumps around someone who stands still, above all under a roof. In a trial, 45 minutes in a hut made a hike up to 75 % too long.
 * GPS stays on, and nothing gets lost if the motion sensor is wrong: the positions are only held back, until it is clear that the person moved.
 */
export function leaveOutStops() {
  /** When the sensor says that the person stands still. The positions from then may come minutes later. */
  let stops: { from: number; to: number }[] = [];
  /** Where the person was last. */
  let at: Fix | null = null;
  /** From the last position near `at` on. */
  let held: Fix[] = [];
  let gone: number | null = null;
  let knowsGps = false;

  /** Further away than `metres` and some times the inaccuracy. */
  const isAway = (from: Fix, fix: Fix, metres: number, times: number) => distance(from, fix) > metres + (fix.accuracy ?? 0) * times;

  function release(fix: Fix) {
    // Rough ones from under the roof are worth nothing as soon as there are exact ones.
    const good = isExact(fix) ? held.filter(isExact) : held;
    at = good.findLast(isExact) ?? at;
    [held, gone] = [[], null];
    return good;
  }

  function walked(fix: Fix): Fix[] {
    const isUsable = fix.accuracy !== null && fix.accuracy >= 0 && fix.accuracy <= MAX_ACCURACY;
    if (!isUsable) return [];
    const stands = stops.some((s) => fix.t > s.from && fix.t <= s.to);
    const isStop = stands || held.length > 0;
    // Wi-Fi can be far off, and more than once at the same place.
    knowsGps ||= isFromGps(fix);
    if (knowsGps && !isFromGps(fix)) return isStop ? [] : [fix];
    // At the start of a recording, a rough position is only good until there is an exact one.
    if (!isStop || !at || (isExact(fix) && !isExact(at))) {
      if (isExact(fix) || !at) at = fix;
      [held, gone] = [[], null];
      return [fix];
    }
    if (!isAway(at, fix, 5, 0.5)) held = [];
    held.push(fix);
    // When the sensor says that the person walks, less is enough. It also says so if someone only picks up the phone.
    if (!(stands ? isAway(at, fix, GONE, ROUGH) : isAway(at, fix, 5, isExact(fix) ? 1 : ROUGH))) {
      gone = null;
      return [];
    }
    gone ??= fix.t;
    return !stands || fix.t - gone >= SURE ? release(fix) : [];
  }

  return {
    feel(motion: Motion) {
      const now = Date.now();
      const last = stops.at(-1);
      if (motion === 'walks' && last?.to === Infinity) last.to = now - FIRST_STEPS;
      if (motion !== 'stands' || last?.to === Infinity) return;
      if (last && now - FIRST_STEPS - last.to < AGAIN) last.to = Infinity;
      else stops.push({ from: now, to: Infinity });
    },

    /** Returns the positions of someone who walks. */
    walked(fixes: Fix[]): Fix[] {
      const good = fixes.flatMap(walked);
      const until = fixes.at(-1)?.t ?? 0;
      stops = stops.filter((s) => s.to > until);
      return good;
    },

    stop() {
      [stops, at, held, gone] = [[], null, [], null];
    },
  };
}
