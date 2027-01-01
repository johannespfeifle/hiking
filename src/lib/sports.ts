import type { Sport } from './types';

interface Kind {
  name: 'Hike' | 'Run' | 'Ride';
  many: string;
  start: string;
  /** The word for it in a GPX file, which other apps read. */
  gpx: string;
  /** In m/s. Whoever is slower for a while stands still. */
  slowest: number;
  /** In m/s. Faster only counts if the phone itself says so. Otherwise the position jumped. */
  fastest: number;
  /** So many times further apart are the points of the track than on a hike. */
  apart: number;
  /** How long positions are collected with the screen off while a route is followed. A wrong turn is noticed that late. */
  watch: number;
  /** Minutes for a kilometre, for 100 m up and for 100 m down. */
  time: [km: number, up: number, down: number];
}

export const SPORTS: Record<Sport, Kind> = {
  hike: {
    name: 'Hike', many: 'Hikes', start: 'Start walking', gpx: 'hiking', slowest: 0.3, fastest: 3, apart: 1, watch: 60_000,
    // Like on the yellow signs in Switzerland, without breaks. They count each slope on its own, see hikingTime in https://github.com/geoadmin/web-mapviewer.
    // This comes close to it: on 17 stages of SwitzerlandMobility it is 4 % too short to 5 % too long. DIN 33466 (4 km/h, 300 m/h up, 500 m/h down) was 17 to 43 % too long.
    time: [13, 10, 3],
  },
  run: {
    name: 'Run', many: 'Runs', start: 'Start running', gpx: 'running', slowest: 0.5, fastest: 6, apart: 1, watch: 30_000,
    // Runners count 100 m up like another kilometre.
    time: [6.5, 6.5, 0],
  },
  ride: {
    name: 'Ride', many: 'Rides', start: 'Start riding', gpx: 'cycling', slowest: 1, fastest: 20, apart: 2, watch: 15_000,
    // A trekking bike at 18 km/h. Only a first guess, like the one for runs: after a kilometre, the person's own speed counts.
    time: [3.3, 6, 0],
  },
};

export const ALL_SPORTS = Object.keys(SPORTS) as Sport[];
export const SPORT_NAMES = Object.fromEntries(ALL_SPORTS.map((s) => [s, SPORTS[s].name])) as Record<Sport, string>;

/** What a route can be planned for. A ride is missing until its trail files are online, see `scripts/trails/README.md`. During a recorded ride it is there, by way of the server. */
export const PLANNED_SPORTS: Partial<Record<Sport, string>> = { hike: SPORTS.hike.name, run: SPORTS.run.name };

/** Everything from before there were others is a hike. */
export const toSport = (v: string | null | undefined): Sport => (v === 'run' || v === 'ride' ? v : 'hike');

/** Without breaks. */
export function timeFor(sport: Sport, metres: number, up: number | null, down: number | null): number {
  const [km, climb, fall] = SPORTS[sport].time;
  return ((metres / 1000) * km + ((up ?? 0) / 100) * climb + ((down ?? 0) / 100) * fall) * 60_000;
}
