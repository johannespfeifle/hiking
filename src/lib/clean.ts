import type { Fix } from './geo';

/** GPS is off to the same side for many seconds, because of houses, trees and the air. So each position counts less than its accuracy promises. */
const OFF = 1.2;
/** GPS measures speed and direction far better than places, but never better than this, in m/s. */
const SPEED = 0.5;
/** So much do people change their speed and direction within a second, in m/s: the faster they are, the more. With less, hairpins get too round. */
const turns = (speed: number) => 0.4 + 0.3 * speed;
/**
 * But a way bends by the metre, not by the second, so whoever is slow turns less. This, divided by the accuracy, is the most that counts, in radians for the
 * square root of a metre. Mountain paths on the map turn by about 0.1. With exact GPS, several times more is possible, so hairpins stay sharp. The less
 * exact it is, the less a bend differs from a mistake. Without this limit, slow people got a zigzag.
 */
const BENDS = 3;
/** What is so many times further off than it should be is a mistake, for example an echo from a wall. The further off, the less it counts. */
const WRONG = 2;
/**
 * Whoever got less than this part of the way that their speed allows stood still in between. GPS moves around then, so they are still in the same place,
 * give or take this part of what GPS saw. Otherwise, each stop puts a hook into the line.
 */
const STOOD = 1 / 3;

type Pair = [east: number, north: number];
/** Where someone is, in metres, and how fast they go there. The rest says how unsure both are, and how much one depends on the other. */
interface Guess {
  place: Pair;
  speed: Pair;
  pp: number;
  pv: number;
  vv: number;
}

/** Where they are so many seconds later if they just go on. */
const goOn = ({ place, speed, pp, pv, vv }: Guess, s: number, turn: number): Guess => ({
  place: [place[0] + s * speed[0], place[1] + s * speed[1]],
  speed,
  pp: pp + 2 * s * pv + s * s * vv + (turn ** 2 * s ** 3) / 3,
  pv: pv + s * vv + (turn ** 2 * s * s) / 2,
  vv: vv + turn ** 2 * s,
});

/** Where they are after a stop, if GPS saw them so far away. They may go on in any direction. */
const stop = ({ place, pp }: Guess, metres: number, speed: number): Guess => ({
  place, speed: [0, 0], pp: pp + (STOOD * metres) ** 2, pv: 0, vv: speed ** 2 + SPEED ** 2,
});

/** Takes in what was measured. The surer the guess already was, the less changes. */
function measure(guess: Guess, what: 'place' | 'speed', [east, north]: Pair, inexact: number): Guess {
  const { pp, pv, vv } = guess;
  const [p, v] = what === 'place' ? [pp, pv] : [pv, vv];
  const [x, y] = [east - guess[what][0], north - guess[what][1]];
  let all = (what === 'place' ? pp : vv) + inexact ** 2;
  all *= Math.max(1, (x * x + y * y) / (2 * all * WRONG ** 2));
  const moved = ([a, b]: Pair, by: number): Pair => [a + (by / all) * x, b + (by / all) * y];
  return { place: moved(guess.place, p), speed: moved(guess.speed, v), pp: pp - (p * p) / all, pv: pv - (p * v) / all, vv: vv - (v * v) / all };
}

/** Corrects a guess by what turned out later. `expected` is what followed from it for that moment: `s` seconds after it, or after a stop. */
function lookBack(guess: Guess, expected: Guess, later: Guess, s: number, stood: boolean): Guess {
  const { pp, pv, vv } = guess;
  const { pp: a, pv: b, vv: d } = expected;
  const correct = (now: Pair, p: number, v: number) =>
    now.map((n, k) => n + ((p * d - v * b) * (later.place[k] - expected.place[k]) + (v * a - p * b) * (later.speed[k] - expected.speed[k])) / (a * d - b * b)) as Pair;
  if (stood) return { ...guess, place: correct(guess.place, pp, 0), speed: correct(guess.speed, pv, 0) };
  return { ...guess, place: correct(guess.place, pp + s * pv, pv), speed: correct(guess.speed, pv + s * vv, vv) };
}

/** What the phone knows about speed and direction, or null. What it does not know is negative. Below `SPEED`, more of it is wrong than right. */
function movement({ speed, course, speedAccuracy, courseAccuracy }: Fix): { speed: Pair; inexact: number } | null {
  if (speed == null || course == null || speed < SPEED || Math.min(course, speedAccuracy ?? 0, courseAccuracy ?? 0) < 0) return null;
  const angle = (course * Math.PI) / 180;
  const sideways = (speed * Math.PI * (courseAccuracy ?? 0)) / 180;
  return { speed: [speed * Math.sin(angle), speed * Math.cos(angle)], inexact: Math.max(SPEED, speedAccuracy ?? 0, sideways) };
}

/**
 * The line that someone really walked, as one place for each position of GPS. Joined as they are, those make a zigzag, because each one is some metres
 * off. But GPS also measures speed and direction. All of that together, with what came before and after it, shows where the person was. Bends stay,
 * because the direction tells when someone turned. This is a Kalman filter that runs forwards and then backwards, as usual for tracks.
 */
export function cleanLine(fixes: Fix[]): { lat: number; lng: number }[] {
  if (fixes.length === 0) return [];
  const [from] = fixes;
  const north = 111_195;
  const east = north * Math.cos((from.lat * Math.PI) / 180);
  const places = fixes.map(({ lat, lng }): Pair => [(lng - from.lng) * east, (lat - from.lat) * north]);
  const speeds = fixes.map(({ speed }) => Math.max(0, speed ?? 0));
  const inexact = fixes.map(({ accuracy }) => Math.max(3, accuracy ?? 20));
  const metresTo = (a: number, b: number) => Math.hypot(places[b][0] - places[a][0], places[b][1] - places[a][1]);
  const speedBetween = (a: number, b: number) => metresTo(a, b) / Math.max(1, (fixes[b].t - fixes[a].t) / 1000);
  /**
   * For phones that say too little about slow people, or nothing. Over some points, because a single one can jump. And before or after this one, because
   * both together are no way at all in a hairpin.
   */
  const speedAround = (i: number) => Math.max(speedBetween(Math.max(0, i - 4), i - 1), speedBetween(i, Math.min(fixes.length - 1, i + 3)));
  let guess: Guess = { place: [0, 0], speed: [0, 0], pp: 1e6, pv: 0, vv: 100 };
  const steps = fixes.map((fix, i) => {
    let [s, stood, expected] = [0, false, guess];
    if (i > 0) {
      s = (fix.t - fixes[i - 1].t) / 1000;
      const metres = metresTo(i - 1, i);
      stood = metres < (STOOD * s * (speeds[i - 1] + speeds[i])) / 2;
      // Whoever brakes was fast just before.
      const fastest = Math.max(speeds[i - 1], speeds[i]);
      const bends = (BENDS / Math.max(inexact[i - 1], inexact[i])) * Math.max(fastest, speedAround(i)) ** 1.5;
      // Whoever still stood at the first point left at some moment in between. Otherwise, the line would begin behind them. Right after the start, the
      // phone often knows no speed. Then they most likely stood too.
      const leaves = !stood && i === 1 && speeds[0] < SPEED;
      if (leaves) s /= 2;
      expected = stood ? stop(guess, metres, fastest) : goOn(guess, s, leaves ? turns(fastest) : Math.min(turns(fastest), bends));
    }
    guess = measure(expected, 'place', places[i], OFF * inexact[i]);
    const moves = movement(fix);
    if (moves) guess = measure(guess, 'speed', moves.speed, moves.inexact);
    return { s, stood, expected, guess };
  });
  for (let i = steps.length - 2; i >= 0; i--) {
    const { s, stood, expected, guess: later } = steps[i + 1];
    steps[i].guess = lookBack(steps[i].guess, expected, later, s, stood);
  }
  return steps.map(({ guess: { place } }) => ({ lat: from.lat + place[1] / north, lng: from.lng + place[0] / east }));
}
