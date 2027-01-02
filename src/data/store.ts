import type { PowerEntry } from '../lib/batteryLog';
import { cleanLine } from '../lib/clean';
import type { Fix } from '../lib/geo';
import { isUnnamed, unnamed } from '../lib/routeNames';
import { SPORTS, toSport } from '../lib/sports';
import { bestHeights, hikeStats } from '../lib/track';
import type { Day, Hike, LngLat, Photo, Place, PlaceList, Pt, Route, Sport, TrackPoint } from '../lib/types';

type Param = string | number | null;

/** The part of expo-sqlite used here, so that tests can run on Node's SQLite. */
export interface Db {
  execSync(sql: string): void;
  runSync(sql: string, params: Param[]): unknown;
  getAllSync<T>(sql: string, params: Param[]): T[];
  getFirstSync<T>(sql: string, params: Param[]): T | null;
  withTransactionSync(task: () => void): void;
}

/** Each entry upgrades the database by one version. Only ever append to this list. */
const MIGRATIONS = [
  `
  CREATE TABLE lists (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, emoji TEXT NOT NULL, color TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE TABLE places (
    id TEXT PRIMARY KEY, listId TEXT NOT NULL REFERENCES lists(id),
    name TEXT NOT NULL, note TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE TABLE photos (
    id TEXT PRIMARY KEY, placeId TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    file TEXT NOT NULL
  );
  CREATE TABLE routes (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, note TEXT NOT NULL, waypoints TEXT, points TEXT NOT NULL,
    distance REAL NOT NULL, ascent REAL, descent REAL, createdAt INTEGER NOT NULL
  );
  CREATE TABLE hikes (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, note TEXT NOT NULL, status TEXT NOT NULL,
    startedAt INTEGER NOT NULL, endedAt INTEGER, activeMs INTEGER NOT NULL,
    segment INTEGER NOT NULL, segmentStartedAt INTEGER NOT NULL,
    distance REAL NOT NULL, ascent REAL NOT NULL, descent REAL NOT NULL, movingMs INTEGER NOT NULL,
    batteryStart REAL, batteryEnd REAL
  );
  CREATE TABLE trackPoints (
    id INTEGER PRIMARY KEY AUTOINCREMENT, hikeId TEXT NOT NULL REFERENCES hikes(id) ON DELETE CASCADE,
    segment INTEGER NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, ele REAL, t INTEGER NOT NULL
  );
  CREATE INDEX trackPointsByHike ON trackPoints(hikeId, id);
  CREATE INDEX photosByPlace ON photos(placeId);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  INSERT INTO lists VALUES
    ('favourites', 'Favourites', '❤️', '#d64545', 1),
    ('want-to-go', 'Want to go', '🚩', '#2f7d4f', 2),
    ('been-there', 'Been there', '⭐️', '#c98a1b', 3);
  `,
  `
  ALTER TABLE routes ADD COLUMN overnight TEXT;
  ALTER TABLE routes ADD COLUMN days TEXT;
  `,
  // For syncing: when each entry last changed, and what was deleted.
  `
  ALTER TABLE lists ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE places ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE photos ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE routes ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE hikes ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0;
  UPDATE lists SET updatedAt = createdAt;
  UPDATE places SET updatedAt = createdAt;
  UPDATE routes SET updatedAt = createdAt;
  UPDATE hikes SET updatedAt = coalesce(endedAt, startedAt);
  CREATE TABLE deletions (kind TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (kind, id));
  `,
  // What the phone did during a recording. Stays on this device: neither synced nor in the backup.
  `
  CREATE TABLE powerLog (
    id INTEGER PRIMARY KEY AUTOINCREMENT, hikeId TEXT NOT NULL REFERENCES hikes(id) ON DELETE CASCADE, data TEXT NOT NULL
  );
  CREATE INDEX powerLogByHike ON powerLog(hikeId, id);
  `,
  // For places from Google Maps.
  `
  ALTER TABLE places ADD COLUMN link TEXT;
  ALTER TABLE places ADD COLUMN rough INTEGER;
  `,
  // Heights of the ground for finished hikes. What GPS had measured stays on this device.
  `
  ALTER TABLE hikes ADD COLUMN ground INTEGER;
  ALTER TABLE trackPoints ADD COLUMN gpsEle REAL;
  `,
  // Where the heights of a route are from. How exact each point is, and its height by the barometer.
  `
  ALTER TABLE routes ADD COLUMN heights INTEGER;
  ALTER TABLE trackPoints ADD COLUMN accuracy REAL;
  ALTER TABLE trackPoints ADD COLUMN baro REAL;
  `,
  // Runs and rides. Everything from before is a hike.
  'ALTER TABLE hikes ADD COLUMN sport TEXT;',
  // Routes for running and riding. The others are for walking.
  'ALTER TABLE routes ADD COLUMN sport TEXT;',
  // What GPS said about a point, from which its place in the line comes. Stays on this device, like the heights of GPS.
  `
  ALTER TABLE trackPoints ADD COLUMN gpsLat REAL;
  ALTER TABLE trackPoints ADD COLUMN gpsLng REAL;
  ALTER TABLE trackPoints ADD COLUMN speed REAL;
  ALTER TABLE trackPoints ADD COLUMN speedAccuracy REAL;
  ALTER TABLE trackPoints ADD COLUMN course REAL;
  ALTER TABLE trackPoints ADD COLUMN courseAccuracy REAL;
  `,
  // Their lines can get better with the ways on the map, which happens together with the heights, see services/level.ts.
  'UPDATE hikes SET ground = NULL WHERE id IN (SELECT hikeId FROM trackPoints WHERE gpsLat IS NOT NULL);',
  // Once more, because the first version pulled them too far to the ways.
  'UPDATE hikes SET ground = NULL WHERE id IN (SELECT hikeId FROM trackPoints WHERE gpsLat IS NOT NULL);',
  // And again, because whoever walked slowly got a zigzag.
  'UPDATE hikes SET ground = NULL WHERE id IN (SELECT hikeId FROM trackPoints WHERE gpsLat IS NOT NULL);',
  // And again, because the same way there and back was two lines.
  'UPDATE hikes SET ground = NULL WHERE id IN (SELECT hikeId FROM trackPoints WHERE gpsLat IS NOT NULL);',
];
/** What GPS said about a point of a hike. */
export type MeasuredPoint = Fix & { segment: number };

const POINT = 'id, segment, lat, lng, ele, t, accuracy, baro';

/** A point of a recording is sure once so many have come after it. Until then, each new one still shows better where the person was. */
const UNSURE = 50;
/** So many before those are enough to know how they were going. */
const LEAD = 50;

/** For new lists of an import: icon and color. */
export const PINS = [
  ['📍', '#1f5fbf'], ['🟢', '#2f7d4f'], ['🟠', '#c98a1b'], ['🟣', '#7a4bb5'], ['🔵', '#1f5fbf'], ['🟡', '#c98a1b'], ['🟤', '#5f6b64'], ['🔴', '#d64545'],
] as const;

export function migrate(db: Db) {
  db.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const version = db.getFirstSync<{ user_version: number }>('PRAGMA user_version', [])!.user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.withTransactionSync(() => {
      db.execSync(MIGRATIONS[v]);
      db.execSync(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

const COLUMNS = {
  lists: ['id', 'name', 'emoji', 'color', 'createdAt', 'updatedAt'],
  places: ['id', 'listId', 'name', 'note', 'lat', 'lng', 'link', 'rough', 'createdAt', 'updatedAt'],
  photos: ['id', 'placeId', 'file', 'updatedAt'],
  routes: ['id', 'name', 'note', 'waypoints', 'overnight', 'days', 'points', 'distance', 'ascent', 'descent', 'heights', 'sport', 'createdAt', 'updatedAt'],
  hikes: [
    'id', 'name', 'note', 'status', 'startedAt', 'endedAt', 'activeMs', 'segment', 'segmentStartedAt',
    'distance', 'ascent', 'descent', 'movingMs', 'ground', 'batteryStart', 'batteryEnd', 'sport', 'updatedAt',
  ],
} as const;

export type Table = keyof typeof COLUMNS;
/** Parents before children. */
const TABLES = Object.keys(COLUMNS) as Table[];

/** What a device has, so that another one can work out what is missing on either side. */
export interface SyncState {
  times: Record<Table, Record<string, number>>;
  deletions: [Table, string, number][];
}
type RouteRow = Omit<Route, 'waypoints' | 'overnight' | 'days' | 'points'> & {
  waypoints: string | null;
  overnight: string | null;
  days: string | null;
  points: string;
};

/** `days` is empty for routes saved before multi-day planning existed. */
export type RouteListItem = Pick<Route, 'id' | 'name' | 'days' | 'distance' | 'ascent' | 'descent' | 'sport'> & { updatedAt: number };

function toRoute(r: RouteRow): Route {
  const points = JSON.parse(r.points) as Pt[];
  return {
    ...r,
    waypoints: r.waypoints ? (JSON.parse(r.waypoints) as LngLat[]) : null,
    overnight: r.overnight ? (JSON.parse(r.overnight) as number[]) : [],
    // Routes saved before multi-day planning existed have no days.
    days: r.days
      ? (JSON.parse(r.days) as Day[])
      : [{ end: points.length - 1, distance: r.distance, ascent: r.ascent, descent: r.descent }],
    points,
  };
}

/** `onChange` runs after every change. `onlyPoints` means that nothing but new GPS points was added. */
export function createStore(db: Db, newId: () => string, onChange: (onlyPoints: boolean) => void = () => {}) {
  /** Inserts or updates. Unlike INSERT OR REPLACE, this does not cascade deletes to child rows. */
  function put<T extends { id: string }>(table: Table, row: T, at = nextTime(table, row.id)) {
    const cols = COLUMNS[table];
    const values = cols.map((c) => c === 'updatedAt' ? at : ((row as Record<string, unknown>)[c] ?? null)) as Param[];
    const updates = cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`);
    db.runSync(
      `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
       ON CONFLICT(id) DO UPDATE SET ${updates.join(', ')}`,
      values,
    );
    db.runSync('DELETE FROM deletions WHERE kind = ? AND id = ?', [table, row.id]);
  }

  const timeOf = (table: Table, id: string) =>
    db.getFirstSync<{ updatedAt: number }>(`SELECT updatedAt FROM ${table} WHERE id = ?`, [id])?.updatedAt ?? null;

  const deletedAt = (table: Table, id: string) =>
    db.getFirstSync<{ at: number }>('SELECT at FROM deletions WHERE kind = ? AND id = ?', [table, id])?.at ?? null;

  /** Always later than the last change, even if the clock was set back. */
  const nextTime = (table: Table, id: string) =>
    Math.max(Date.now(), (timeOf(table, id) ?? -1) + 1, (deletedAt(table, id) ?? -1) + 1);

  function remove(table: Table, id: string, at = nextTime(table, id)) {
    db.runSync(`DELETE FROM ${table} WHERE id = ?`, [id]);
    db.runSync(
      'INSERT INTO deletions VALUES (?, ?, ?) ON CONFLICT(kind, id) DO UPDATE SET at = max(at, excluded.at)',
      [table, id, at],
    );
  }

  /** The track read last, so that a new GPS point does not read all of it again. */
  let track: { hikeId: string; points: TrackPoint[] } | null = null;

  function change<T>(task: () => T, onlyPoints = false): T {
    let result!: T;
    db.withTransactionSync(() => {
      result = task();
    });
    if (!onlyPoints) track = null;
    onChange(onlyPoints);
    return result;
  }

  const putRoute = (r: Route, at?: number) =>
    put('routes', {
      ...r,
      waypoints: r.waypoints && JSON.stringify(r.waypoints),
      // Backups from before multi-day planning lack both.
      overnight: r.overnight ? JSON.stringify(r.overnight) : null,
      days: r.days ? JSON.stringify(r.days) : null,
      points: JSON.stringify(r.points),
    }, at);

  const insertPoint = (hikeId: string, p: Omit<TrackPoint, 'id'>) =>
    db.runSync('INSERT INTO trackPoints (hikeId, segment, lat, lng, ele, t, accuracy, baro) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
      hikeId, p.segment, p.lat, p.lng, p.ele, p.t, p.accuracy ?? null, p.baro ?? null,
    ]);
  const insertFix = (h: Hike, f: Fix) =>
    db.runSync(
      `INSERT INTO trackPoints (hikeId, segment, lat, lng, ele, t, accuracy, baro, gpsLat, gpsLng, speed, speedAccuracy, course, courseAccuracy)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        h.id, h.segment, f.lat, f.lng, f.ele, Math.round(f.t), f.accuracy, f.baro ?? null,
        f.lat, f.lng, f.speed ?? null, f.speedAccuracy ?? null, f.course ?? null, f.courseAccuracy ?? null,
      ],
    );
  /** Puts the new points and the unsure ones before them where the person really was. */
  function putLine(h: Hike, added: number) {
    const recent = db
      .getAllSync<Fix & { id: number }>(
        `SELECT id, t, gpsLat AS lat, gpsLng AS lng, accuracy, speed, speedAccuracy, course, courseAccuracy FROM trackPoints
        WHERE hikeId = ? AND segment = ? AND gpsLat IS NOT NULL ORDER BY id DESC LIMIT ?`,
        [h.id, h.segment, added + UNSURE + LEAD],
      )
      .reverse();
    const line = cleanLine(recent);
    for (let i = Math.max(0, recent.length - added - UNSURE); i < recent.length; i++) {
      db.runSync('UPDATE trackPoints SET lat = ?, lng = ? WHERE id = ?', [line[i].lat, line[i].lng, recent[i].id]);
    }
  }
  /** What GPS said stays beside it. */
  const putHeights = (points: TrackPoint[], heights: (number | null)[]) =>
    points.map((p, i) => {
      db.runSync('UPDATE trackPoints SET gpsEle = coalesce(gpsEle, ele), ele = ? WHERE id = ?', [heights[i], p.id]);
      return { ...p, ele: heights[i] };
    });

  const getHike = (id: string) => db.getFirstSync<Hike>('SELECT * FROM hikes WHERE id = ?', [id]);

  const hikePoints = (hikeId: string, afterId = 0) =>
    db.getAllSync<TrackPoint>(
      `SELECT ${POINT} FROM trackPoints WHERE hikeId = ? AND id > ? ORDER BY id`,
      [hikeId, afterId],
    );

  const activeHike = () =>
    db.getFirstSync<Hike>("SELECT * FROM hikes WHERE status <> 'finished' ORDER BY startedAt DESC", []);

  const closeSegment = (h: Hike, now: number) =>
    h.status === 'recording' ? h.activeMs + Math.max(0, now - h.segmentStartedAt) : h.activeMs;

  return {
    // Places
    lists: () => db.getAllSync<PlaceList>('SELECT * FROM lists ORDER BY createdAt', []),
    getList: (id: string) => db.getFirstSync<PlaceList>('SELECT * FROM lists WHERE id = ?', [id]),
    saveList(input: Omit<PlaceList, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): string {
      const id = input.id ?? newId();
      const old = db.getFirstSync<PlaceList>('SELECT * FROM lists WHERE id = ?', [id]);
      change(() => put('lists', { ...input, id, createdAt: old?.createdAt ?? Date.now() }));
      return id;
    },
    /** Swaps a list with the one before or behind it. The order is the one in which they were made, so that it is synced as well. */
    moveList(id: string, by: -1 | 1) {
      const lists = this.lists();
      const at = lists.findIndex((l) => l.id === id);
      const other = lists[at + by];
      if (at < 0 || !other) return;
      [lists[at], lists[at + by]] = [other, lists[at]];
      // Two that were made in the same millisecond need different times now.
      let time = -Infinity;
      const times = lists.map((l) => l.createdAt).sort((a, b) => a - b).map((t) => (time = Math.max(t, time + 1)));
      change(() => lists.forEach((l, i) => l.createdAt !== times[i] && put('lists', { ...l, createdAt: times[i] })));
    },
    /** Deletes a list with its places. The last list always stays, then it returns false. */
    deleteList(id: string): boolean {
      if (db.getAllSync('SELECT id FROM lists', []).length <= 1) return false;
      change(() => {
        for (const p of db.getAllSync<{ id: string }>('SELECT id FROM places WHERE listId = ?', [id])) remove('places', p.id);
        remove('lists', id);
      });
      return true;
    },
    places: () => db.getAllSync<Place>('SELECT * FROM places ORDER BY createdAt DESC', []),
    getPlace: (id: string) => db.getFirstSync<Place>('SELECT * FROM places WHERE id = ?', [id]),
    savePlace(input: Omit<Place, 'id' | 'createdAt'> & { id?: string; createdAt?: number }): string {
      const id = input.id ?? newId();
      change(() => put('places', { ...input, id, createdAt: input.createdAt ?? Date.now() }));
      return id;
    },
    movePlaces(ids: string[], listId: string) {
      change(() => {
        for (const id of ids) {
          const place = this.getPlace(id);
          if (place && place.listId !== listId) put('places', { ...place, listId });
        }
      });
    },
    /** Saves many places at once, each into the list with its name. Missing lists are added. */
    addPlaces(places: ({ list: string } & Omit<Place, 'id' | 'listId' | 'createdAt' | 'updatedAt'>)[]) {
      change(() => {
        const plain = (name: string) => name.trim().toLocaleLowerCase();
        const ids = new Map(this.lists().map((l) => [plain(l.name), l.id]));
        const used = this.lists().map((l) => l.emoji);
        const now = Date.now();
        for (const { list, ...place } of places) {
          let listId = ids.get(plain(list));
          if (!listId) {
            listId = newId();
            // The one used least, so that lists look different on the map.
            const times = (emoji: string) => used.filter((e) => e === emoji).length;
            const [emoji, color] = PINS.reduce((a, b) => (times(b[0]) < times(a[0]) ? b : a));
            used.push(emoji);
            // One millisecond apart, which keeps their order.
            put('lists', { id: listId, name: list, emoji, color, createdAt: now + ids.size });
            ids.set(plain(list), listId);
          }
          put('places', { ...place, id: newId(), listId, createdAt: now });
        }
      });
    },
    /** Moves places to where they were found. `at` is null for those that were not. Places moved or deleted since `from` stay as they are. */
    setSpots(spots: { id: string; from: { lat: number; lng: number }; at: { lat: number; lng: number } | null }[]) {
      change(() => {
        for (const { id, from, at } of spots) {
          const place = this.getPlace(id);
          if (!place?.rough || place.lat !== from.lat || place.lng !== from.lng) continue;
          put('places', { ...place, ...at, rough: at ? null : 2 });
        }
      });
    },
    deletePlace: (id: string) => change(() => remove('places', id)),
    photos: (placeId?: string) =>
      placeId === undefined
        ? db.getAllSync<Photo>('SELECT * FROM photos', [])
        : db.getAllSync<Photo>('SELECT * FROM photos WHERE placeId = ? ORDER BY rowid', [placeId]),
    addPhoto: (placeId: string, file: string) =>
      change(() => {
        put('photos', { id: newId(), placeId, file });
        // Counts as a change of the place, so that it wins over an earlier deletion elsewhere.
        db.runSync('UPDATE places SET updatedAt = ? WHERE id = ?', [nextTime('places', placeId), placeId]);
      }),
    deletePhoto: (id: string) => change(() => remove('photos', id)),

    // Routes
    routes: () => db.getAllSync<RouteRow>('SELECT * FROM routes ORDER BY createdAt DESC', []).map(toRoute),
    /** For lists. Leaves out the points, which are nearly all of the data. */
    routeList: () =>
      db
        .getAllSync<Omit<RouteListItem, 'days'> & { days: string | null }>(
          'SELECT id, name, days, distance, ascent, descent, sport, updatedAt FROM routes ORDER BY createdAt DESC',
          [],
        )
        .map((r): RouteListItem => ({ ...r, days: r.days ? (JSON.parse(r.days) as Day[]) : [] })),
    getRoute(id: string): Route | null {
      const row = db.getFirstSync<RouteRow>('SELECT * FROM routes WHERE id = ?', [id]);
      return row && toRoute(row);
    },
    saveRoute(input: Omit<Route, 'id' | 'createdAt'> & { id?: string; createdAt?: number }): string {
      const id = input.id ?? newId();
      change(() => putRoute({ ...input, id, createdAt: input.createdAt ?? Date.now() }));
      return id;
    },
    /** When it last changed, or null if there is no such route. */
    routeTime: (id: string) => timeOf('routes', id),
    /** Those planned in the app whose heights are not from `source`, and all without any. A GPX file with heights keeps its own. */
    routesWithout: (source: number) =>
      db
        .getAllSync<{ id: string }>('SELECT id FROM routes WHERE coalesce(heights, 0) <> ? AND (waypoints IS NOT NULL OR ascent IS NULL)', [source])
        .map((r) => r.id),
    deleteRoute: (id: string) =>
      change(() => {
        remove('routes', id);
        // The names of its points, see services/usePointNames.
        db.runSync('DELETE FROM settings WHERE key = ?', [`pointNames/${id}`]);
      }),

    // Hikes
    hikes: () =>
      db.getAllSync<Hike>("SELECT * FROM hikes WHERE status = 'finished' ORDER BY startedAt DESC", []),
    getHike,
    hikePoints,
    /** What there is and when it last changed, without reading any points. */
    changeTimes: (table: 'routes' | 'hikes') =>
      db.getAllSync<{ id: string; updatedAt: number }>(`SELECT id, updatedAt FROM ${table}${table === 'hikes' ? " WHERE status = 'finished'" : ''}`, []),
    /** Same as hikePoints, but fast for a hike that is being recorded: only the points that are new or unsure are read. */
    track(hikeId: string): TrackPoint[] {
      const known = track?.hikeId === hikeId ? track.points : [];
      const added = hikePoints(hikeId, known.at(-1)?.id);
      const points = added.length ? [...known, ...added] : known;
      track = { hikeId, points };
      return points;
    },
    activeHike,
    saveHikeText: (id: string, name: string, note: string) =>
      change(() => db.runSync('UPDATE hikes SET name = ?, note = ?, updatedAt = ? WHERE id = ?', [name, note, nextTime('hikes', id), id])),
    /** Also for the one that is being recorded. When someone stands still is not the same in every sport, so the time in movement changes too. */
    setSport(id: string, sport: Sport) {
      const h = getHike(id);
      if (!h || toSport(h.sport) === sport) return;
      const name = isUnnamed(h.name) ? unnamed(h.startedAt, SPORTS[sport].name) : h.name;
      const movingMs = h.status === 'finished' ? hikeStats(hikePoints(id), false, sport).movingMs : h.movingMs;
      change(() => put('hikes', { ...h, sport, name, movingMs }));
    },
    /**
     * What GPS measured at each point of a recording, in the same order as hikePoints. Null for hikes from other devices, and for those from before 2027,
     * which stay as they are.
     */
    measured(id: string): MeasuredPoint[] | null {
      const points = db.getAllSync<MeasuredPoint>(
        `SELECT segment, t, gpsLat AS lat, gpsLng AS lng, coalesce(gpsEle, ele) AS ele, accuracy, speed, speedAccuracy, course, courseAccuracy
        FROM trackPoints WHERE hikeId = ? ORDER BY id`,
        [id],
      );
      return points.length > 0 && points.every((p) => p.lat !== null) ? points : null;
    },
    /** Gives a finished hike the heights of the ground, one for each point, and its final line, if there is a better one. */
    setGround(id: string, ground: number[], line?: { lat: number; lng: number }[]) {
      const h = getHike(id);
      const points = hikePoints(id).map((p, i) => ({ ...p, lat: line?.[i]?.lat ?? p.lat, lng: line?.[i]?.lng ?? p.lng }));
      if (h?.status !== 'finished' || h.ground === 2 || points.length !== ground.length) return;
      change(() => {
        if (line) for (const p of points) db.runSync('UPDATE trackPoints SET lat = ?, lng = ? WHERE id = ?', [p.lat, p.lng, p.id]);
        const { distance, ascent, descent, movingMs } = hikeStats(putHeights(points, bestHeights(points, ground)), true, toSport(h.sport));
        put('hikes', { ...h, distance: line ? distance : h.distance, ascent, descent, movingMs, ground: 2 });
      });
    },
    deleteHike: (id: string) => change(() => remove('hikes', id)),
    startHike(name: string, now: number, battery: number | null = null, sport: Sport = 'hike'): string {
      if (activeHike()) throw new Error('A hike is already being recorded.');
      const id = newId();
      const hike: Hike = {
        id, sport, name, note: '', status: 'recording', startedAt: now, endedAt: null, activeMs: 0,
        segment: 0, segmentStartedAt: now, distance: 0, ascent: 0, descent: 0, movingMs: 0,
        batteryStart: battery, batteryEnd: null,
      };
      change(() => put('hikes', hike));
      return id;
    },
    pauseHike(id: string, now: number) {
      const h = getHike(id);
      if (h?.status !== 'recording') return;
      change(() => put('hikes', { ...h, status: 'paused', activeMs: closeSegment(h, now) }));
    },
    resumeHike(id: string, now: number) {
      const h = getHike(id);
      if (h?.status !== 'paused') return;
      change(() =>
        put('hikes', { ...h, status: 'recording', segment: h.segment + 1, segmentStartedAt: now }),
      );
    },
    finishHike(id: string, now: number, battery: number | null = null) {
      const h = getHike(id);
      if (!h || h.status === 'finished') return;
      const points = hikePoints(id);
      change(() => {
        const better = putHeights(points, bestHeights(points));
        put('hikes', {
          ...h, ...hikeStats(better, false, toSport(h.sport)), status: 'finished', endedAt: now, activeMs: closeSegment(h, now), batteryEnd: battery,
        });
      });
    },
    /** Tells nobody, because nothing on the screen shows it during a recording. */
    addPower: (hikeId: string, entry: PowerEntry) =>
      void db.runSync('INSERT INTO powerLog (hikeId, data) VALUES (?, ?)', [hikeId, JSON.stringify(entry)]),
    powerLog: (hikeId: string): PowerEntry[] =>
      db.getAllSync<{ data: string }>('SELECT data FROM powerLog WHERE hikeId = ? ORDER BY id', [hikeId]).map((r) => JSON.parse(r.data)),
    /** Stores new points of the running recording. They are on disk before this returns. */
    addFixes(fixes: Fix[]) {
      const h = activeHike();
      if (h?.status !== 'recording' || fixes.length === 0) return;
      change(() => {
        for (const f of fixes) insertFix(h, f);
        putLine(h, fixes.length);
        if (track) track.points = track.points.slice(0, -UNSURE);
      }, true);
    },

    // Settings
    getSetting: (key: string) =>
      db.getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])?.value ?? null,
    setSetting: (key: string, value: string) =>
      change(() => {
        db.runSync(
          'INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
          [key, value],
        );
      }),

    /** Writes backup records in one go: either all of them are stored or none. */
    restore(records: BackupRecord[]) {
      change(() => {
        for (const r of records) {
          const table = `${r.type}s` as Table;
          const { id } = rowOf(r);
          const saved = rowOf(r).updatedAt;
          const local = timeOf(table, id);
          // Bringing back something deleted or newer is a new change. Anything else keeps its
          // time, so that an old backup does not overwrite newer versions on other devices.
          const isChange = deletedAt(table, id) !== null || (local !== null && local > (saved ?? -1));
          putRecord(r, isChange ? nextTime(table, id) : (saved ?? 0));
        }
      });
    },

    // Sync
    syncState(): SyncState {
      const times = {} as SyncState['times'];
      for (const table of TABLES) {
        const rows = db.getAllSync<{ id: string; updatedAt: number }>(
          `SELECT id, updatedAt FROM ${table} ${table === 'hikes' ? "WHERE status = 'finished'" : ''}`,
          [],
        );
        times[table] = Object.fromEntries(rows.map((r) => [r.id, r.updatedAt]));
      }
      const deletions = db
        .getAllSync<{ kind: Table; id: string; at: number }>('SELECT * FROM deletions', [])
        .map((d): [Table, string, number] => [d.kind, d.id, d.at]);
      return { times, deletions };
    },
    /** What the other device lacks or has in an older version. Reads each entry only when it is its turn. */
    newerThan(other: SyncState): (() => BackupRecord | null)[] {
      const gone = new Map(other.deletions.map(([table, id, at]) => [`${table}/${id}`, at]));
      const mine = this.syncState().times;
      const wanted = (table: Table, id: string) =>
        mine[table][id] > Math.max(other.times[table][id] ?? -1, gone.get(`${table}/${id}`) ?? -1);
      const ids = (table: Table) => Object.keys(mine[table]).filter((id) => wanted(table, id));

      const places = this.places();
      const lists = new Set(ids('lists'));
      for (const p of places) {
        // A place needs its list, even if that list was deleted on the other device.
        if (wanted('places', p.id) && other.times.lists[p.listId] === undefined) lists.add(p.listId);
      }
      const lostPlaces = new Set(places.filter((p) => mine.places[p.id] <= (gone.get(`places/${p.id}`) ?? -1)).map((p) => p.id));
      const photos = this.photos().filter((p) => wanted('photos', p.id) && !lostPlaces.has(p.placeId));
      const record = <T extends BackupRecord['type']>(type: T, data: unknown) =>
        (data === null ? null : { type, data }) as BackupRecord | null;
      return [
        ...[...lists].map((id) => () => record('list', this.getList(id))),
        ...ids('places').map((id) => () => record('place', this.getPlace(id))),
        ...photos.map((p) => () => record('photo', p)),
        ...ids('routes').map((id) => () => record('route', this.getRoute(id))),
        ...ids('hikes').map((id) => () => {
          const hike = getHike(id);
          return record('hike', hike && { hike, points: hikePoints(id) });
        }),
      ];
    },
    /** Takes over changes of another device. The newest version of each entry wins. Returns photo files to delete. */
    merge(records: BackupRecord[], deletions: SyncState['deletions']): string[] {
      return change(() => {
        const before = new Set(this.photos().map((p) => p.file));
        for (const r of records) before.add(r.type === 'photo' ? r.data.file : '');
        before.delete('');
        for (const r of records) {
          const table = `${r.type}s` as Table;
          const { id, updatedAt: at = 0 } = rowOf(r);
          if ((timeOf(table, id) ?? -1) >= at) continue;
          if (r.type !== 'list' && (deletedAt(table, id) ?? -1) >= at) continue;
          if (r.type === 'photo' && timeOf('places', r.data.placeId) === null) continue;
          putRecord(r, at);
        }
        const inUse = (listId: string) =>
          db.getFirstSync('SELECT 1 FROM places WHERE listId = ?', [listId]) ||
          db.getAllSync('SELECT id FROM lists', []).length <= 1;
        const byKind = [...deletions].sort((a, b) => TABLES.indexOf(b[0]) - TABLES.indexOf(a[0]));
        for (const [table, id, at] of byKind) {
          if (!TABLES.includes(table)) continue;
          const local = timeOf(table, id);
          if (local !== null && (local > at || (table === 'lists' && inUse(id)))) continue;
          remove(table, id, at);
        }
        for (const p of this.photos()) before.delete(p.file);
        return [...before];
      });
    },
  };

  function putRecord(r: BackupRecord, at: number) {
    if (r.type === 'route') putRoute(r.data, at);
    else if (r.type === 'hike') {
      put('hikes', r.data.hike, at);
      db.runSync('DELETE FROM trackPoints WHERE hikeId = ?', [r.data.hike.id]);
      for (const p of r.data.points) insertPoint(r.data.hike.id, p);
    } else put(`${r.type}s` as Table, r.data, at);
  }
}

const rowOf = (r: BackupRecord): { id: string; updatedAt?: number } => (r.type === 'hike' ? r.data.hike : r.data);

export type BackupRecord =
  | { type: 'list'; data: PlaceList }
  | { type: 'place'; data: Place }
  | { type: 'photo'; data: Photo }
  | { type: 'route'; data: Route }
  | { type: 'hike'; data: { hike: Hike; points: TrackPoint[] } };

export type Store = ReturnType<typeof createStore>;
