import { distance, type Fix } from './geo';

/** What the motion sensor of the phone notices. `steps` only come during a rest, and may be few. */
export type Motion = 'walks' | 'stands' | 'steps';

/** Whoever stands still for this long rests. For less, GPS is not worth switching off. */
const STILL = 30_000;
/** During a rest, GPS looks this often if the person is still there. If the sensor misses the first steps, some 70 m are missing then. */
const LOOK = 60_000;
/** Without an exact position after this time, there is probably a roof. Then the next look can wait. */
const LOOK_TIME = 15_000;
const NO_GPS = 5 * 60_000;
/** Only a position as exact as this shows where the person rests, and that they are still there. Those from Wi-Fi mostly are not. */
export const isExact = ({ accuracy }: Fix) => accuracy !== null && accuracy >= 0 && accuracy <= 20;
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
    rest = { since: stands, at: null, looks: false, looked: 0, gone: null, isSure: false };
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

    /** Takes in positions from GPS, and returns the ones of someone who walks. */
    walked(fixes: Fix[]): Fix[] {
      fixes.forEach(check);
      const since = rest?.since ?? Infinity;
      return fixes.filter((f) => f.t <= since);
    },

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
    },
  };
}
