export type LngLat = [number, number];

/** What is under the feet. A path is a trail or other natural ground. */
export type Ground = 'path' | 'gravel' | 'paved';
export type WayType = 'trail' | 'mountain' | 'foot' | 'track' | 'minor' | 'road' | 'main';
export interface Way {
  ground: Ground;
  type: WayType;
}

export interface Pt {
  lat: number;
  lng: number;
  ele: number | null;
  /** What leads from the point before to this one, if known. */
  way?: Way;
}

export interface PlaceList {
  id: string;
  /** Last change, for syncing. Missing in old backups. */
  updatedAt?: number;
  name: string;
  emoji: string;
  color: string;
  createdAt: number;
}

export interface Place {
  id: string;
  /** Last change, for syncing. Missing in old backups. */
  updatedAt?: number;
  listId: string;
  name: string;
  note: string;
  lat: number;
  lng: number;
  /** The place in Google Maps, if it came from there. */
  link?: string | null;
  /** Set while the spot is only roughly known: 1 at first, 2 after the search did not find it. */
  rough?: number | null;
  createdAt: number;
}

export interface Photo {
  id: string;
  /** Last change, for syncing. Missing in old backups. */
  updatedAt?: number;
  placeId: string;
  /** File name inside the app's photo folder. Absolute paths change on iOS updates. */
  file: string;
}

/** One day of a route. A day trip has exactly one. */
export interface Day {
  /** Position of its last point in the points of the route. */
  end: number;
  distance: number;
  ascent: number | null;
  descent: number | null;
}

export interface Route {
  id: string;
  /** Last change, for syncing. Missing in old backups. */
  updatedAt?: number;
  name: string;
  note: string;
  /** Tapped points of a route planned in the app, or null for an imported GPX. */
  waypoints: LngLat[] | null;
  /** Positions in `waypoints` where a day ends. */
  overnight: number[];
  days: Day[];
  points: Pt[];
  distance: number;
  /** Null when no height data is known. */
  ascent: number | null;
  descent: number | null;
  /** What it was planned for. Missing in everything from before 1 January 2027 and in imported routes, which are for walking. */
  sport?: Sport | null;
  /** 1 if they are from the height model in services/heights. Older ones were up to 60 % too high. */
  heights?: number | null;
  createdAt: number;
}

export type HikeStatus = 'recording' | 'paused' | 'finished';

export type Sport = 'hike' | 'run' | 'ride';

/** Something that was recorded, also a run or a ride. */
export interface Hike {
  id: string;
  /** Missing in everything from before 31 December 2026, which are hikes. */
  sport?: Sport | null;
  /** Last change, for syncing. Missing in old backups. */
  updatedAt?: number;
  name: string;
  note: string;
  status: HikeStatus;
  startedAt: number;
  endedAt: number | null;
  /** Recording time of all closed segments, without pauses. */
  activeMs: number;
  segment: number;
  segmentStartedAt: number;
  distance: number;
  ascent: number;
  descent: number;
  movingMs: number;
  /**
   * 2 if the heights are those of the ground. Null while they are those of GPS. 1 is from a test version with heights that were less exact, and
   * gets the same as null.
   */
  ground?: number | null;
  /** Battery level from 0 to 1, or null if unknown. */
  batteryStart: number | null;
  batteryEnd: number | null;
}

export interface TrackPoint extends Pt {
  id: number;
  segment: number;
  t: number;
  /** How far off GPS may be, in metres. Null in old hikes. */
  accuracy?: number | null;
  /** Height by the barometer, in metres. Only its changes are right. */
  baro?: number | null;
}
