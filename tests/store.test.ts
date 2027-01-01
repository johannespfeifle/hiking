import { expect, test } from 'vitest';
import { backupLines, createBackupReader, createLineSplitter } from '../src/lib/backup';
import { cleanLine } from '../src/lib/clean';
import { formatBattery } from '../src/lib/format';
import { distance } from '../src/lib/geo';
import { createStore, migrate } from '../src/data/store';
import { openTestDb, testStore } from './helpers';

async function all(lines: AsyncIterable<string>) {
  const out: string[] = [];
  for await (const l of lines) out.push(l);
  return out;
}

const fix = (lat: number, t: number, accuracy = 5) => ({ lat, lng: 11, ele: 500, accuracy, t });

function fill(s: ReturnType<typeof testStore>) {
  const place = s.savePlace({ listId: 'favourites', name: 'Hütte 🏔', note: 'a\nb', lat: 47, lng: 11 });
  s.addPhoto(place, 'p1.jpg');
  s.saveRoute({
    name: 'R', note: '', waypoints: [[11, 47], [11, 48]], overnight: [],
    days: [{ end: 0, distance: 5, ascent: null, descent: null }], points: [{ lat: 47, lng: 11, ele: 1 }],
    distance: 5, ascent: null, descent: null,
  });
  const hike = s.startHike('H', 1000);
  s.addFixes([fix(47, 1000), fix(47.0001, 9000)]);
  s.finishHike(hike, 10_000);
  return { place, hike };
}

test('recording: pause, resume and finish', () => {
  const s = testStore();
  const id = s.startHike('H', 1000);
  expect(() => s.startHike('second', 1000)).toThrow('already');
  s.addFixes([fix(47, 1000), fix(47.0001, 11_000)]);
  s.addFixes([fix(47.0002, 21_000)]);
  s.pauseHike(id, 31_000);
  s.addFixes([fix(47.0003, 32_000)]); // ignored while paused
  s.resumeHike(id, 100_000);
  s.addFixes([fix(47.001, 101_000), fix(47.0011, 111_000)]);
  s.finishHike(id, 120_000);
  const h = s.getHike(id)!;
  expect(h).toMatchObject({ status: 'finished', activeMs: 50_000, endedAt: 120_000 });
  expect(s.hikePoints(id).map((p) => [p.segment, p.t])).toEqual([
    [0, 1000], [0, 11_000], [0, 21_000], [1, 101_000], [1, 111_000],
  ]);
  expect(h.distance).toBeCloseTo(33.4, -0.5);
  expect(s.activeHike()).toBeNull();
});

test('a finished hike gets the heights of the ground, once', () => {
  const s = testStore();
  const id = s.startHike('H', 0);
  s.addFixes([0, 1, 2, 3].map((i) => ({ ...fix(47 + i / 1000, i * 60_000 + 1000), ele: i % 2 ? 900 : 500 })));
  s.setGround(id, [100, 110, 120, 130]);
  expect(s.hikePoints(id)[0].ele).toBe(500); // still recording
  s.finishHike(id, 300_000);
  expect(s.getHike(id)!.ground).toBeNull();
  const { updatedAt, distance } = s.getHike(id)!;
  s.setGround(id, [100, 110, 120]); // not these points
  expect(s.getHike(id)!.ground).toBeNull();
  s.setGround(id, [100, 110, 120, 130]);
  expect(s.getHike(id)!.distance).toBe(distance);
  expect(s.hikePoints(id).map((p) => p.ele)).toEqual([100, 110, 120, 130]);
  expect(s.getHike(id)).toMatchObject({ ascent: 30, descent: 0, ground: 2, endedAt: 300_000 });
  expect(s.getHike(id)!.updatedAt).toBeGreaterThan(updatedAt!);
  s.setGround(id, [1, 2, 3, 4]);
  expect(s.hikePoints(id)[0].ele).toBe(100);
});

test('a finished hike gets its final line together with the heights, and what GPS measured stays', () => {
  const s = testStore();
  const id = s.startHike('H', 0);
  const fixes = [0, 1, 2, 3].map((i) => ({ ...fix(47 + i / 1000, i * 60_000), speed: 1.5, speedAccuracy: 0.5, course: 0, courseAccuracy: 20 }));
  s.addFixes(fixes);
  s.finishHike(id, 300_000);
  expect(s.measured(id)).toEqual(fixes.map((f) => ({ ...f, segment: 0 })));
  const line = fixes.map((f) => ({ lat: 47 + (f.lat - 47) * 2, lng: 11.001 }));
  s.setGround(id, [100, 110, 120, 130], line);
  expect(s.hikePoints(id).map(({ lat, lng }) => ({ lat, lng }))).toEqual(line);
  expect(s.getHike(id)!.distance).toBeCloseTo(distance(line[0], line[3]), 0);
  // Not the heights of the ground.
  expect(s.measured(id)).toEqual(fixes.map((f) => ({ ...f, segment: 0 })));
});

test('hikes from another device or a backup have nothing that GPS measured', async () => {
  const s = testStore();
  const { hike } = fill(s);
  const other = testStore('b');
  other.merge(s.newerThan(other.syncState()).map((read) => read()!), []);
  expect(other.hikePoints(hike)).toHaveLength(2);
  expect(other.measured(hike)).toBeNull();
  expect(other.measured('unknown')).toBeNull();
});

test('battery drain is shown as a rate, unless it is unknown', () => {
  const h = 3600000;
  expect(formatBattery(0.9, 0.78, 4 * h)).toBe('about 12 % (3 %/h)');
  expect(formatBattery(0.9, 0.89, h / 2)).toBe('about 1 %');
  expect(formatBattery(0.5, 0.8, h)).toBeNull(); // charged on the way
  expect(formatBattery(null, 0.8, h)).toBeNull();
});

test('finishing a paused hike does not count the pause', () => {
  const s = testStore();
  const id = s.startHike('H', 0);
  s.pauseHike(id, 5000);
  s.finishHike(id, 99_000);
  expect(s.getHike(id)!.activeMs).toBe(5000);
});

test('editing a place keeps its photos, deleting it removes them', () => {
  const s = testStore();
  const { place } = fill(s);
  s.savePlace({ ...s.getPlace(place)!, name: 'New' });
  expect(s.getPlace(place)!.name).toBe('New');
  expect(s.photos(place)).toHaveLength(1);
  s.deletePlace(place);
  expect(s.photos()).toHaveLength(0);
});

test('a list is deleted with its places, but the last list stays', () => {
  const s = testStore();
  const { place } = fill(s);
  const { listId } = s.getPlace(place)!;
  const others = s.places().filter((p) => p.listId !== listId).length;
  expect(s.deleteList(listId)).toBe(true);
  expect(s.getPlace(place)).toBeNull();
  expect(s.photos()).toHaveLength(0);
  expect(s.places()).toHaveLength(others);
  expect(s.deleteList(s.lists()[0].id)).toBe(true);
  expect(s.deleteList(s.lists()[0].id)).toBe(false);
  expect(s.lists()).toHaveLength(1);
});

test('backup restores everything, also when imported twice', async () => {
  const from = testStore();
  fill(from);
  const lines = await all(backupLines(from, () => 'QUJD'));
  const bytes = new TextEncoder().encode(lines.join('\n'));
  const to = testStore();
  for (let round = 0; round < 2; round++) {
    const photos: string[] = [];
    const reader = createBackupReader((file, b64) => photos.push(file + b64));
    const splitter = createLineSplitter(reader.line);
    for (let i = 0; i < bytes.length; i += 7) splitter.push(bytes.subarray(i, i + 7)); // cuts through emoji
    splitter.end();
    to.restore(reader.finish());
    expect(photos).toEqual(['p1.jpgQUJD']);
  }
  const strip = async (s: typeof from) =>
    (await all(backupLines(s, () => 'QUJD'))).map((l) => l.replace(/"id":\d+,/g, ''));
  expect(await strip(to)).toEqual(await strip(from));
});

test('damaged backups are refused', async () => {
  const s = testStore();
  fill(s);
  const lines = await all(backupLines(s, () => 'QUJD'));
  const read = (ls: string[]) => {
    const r = createBackupReader(() => {});
    ls.forEach(r.line);
    return r.finish();
  };
  expect(() => read(lines.slice(0, -1))).toThrow('incomplete');
  expect(() => read(['{}'])).toThrow('not a backup');
  expect(() => read(['nope'])).toThrow('not a backup');
  expect(() => read([lines[0], '{"type":"photo","data":{"file":"../../x.jpg"},"base64":""}'])).toThrow('damaged');
});

test('a route keeps what it was planned for, also in a list, a backup and an old database', async () => {
  const s = testStore();
  const route = { name: 'R', note: '', waypoints: null, overnight: [], days: [], points: [{ lat: 47, lng: 11, ele: 1 }], distance: 5, ascent: null, descent: null };
  const run = s.saveRoute({ ...route, sport: 'run' });
  const old = s.saveRoute(route);
  expect(s.getRoute(run)!.sport).toBe('run');
  expect(s.getRoute(old)!.sport ?? null).toBeNull();
  expect(s.routeList().map((r) => r.sport ?? null).sort()).toEqual([null, 'run'].sort());
  const to = testStore();
  const reader = createBackupReader(() => {});
  (await all(backupLines(s, () => ''))).forEach(reader.line);
  to.restore(reader.finish());
  expect(to.getRoute(run)!.sport).toBe('run');
});

test('a failed restore changes nothing', () => {
  const s = testStore();
  const place = { id: 'x', listId: 'missing', name: 'X', note: '', lat: 1, lng: 1, createdAt: 1 };
  const list = { id: 'new', name: 'N', emoji: 'x', color: 'y', createdAt: 1 };
  expect(() => s.restore([{ type: 'list', data: list }, { type: 'place', data: place }])).toThrow();
  expect(s.lists()).toHaveLength(3);
});

test('a new GPS point only reads the end of the track again, and nothing else', () => {
  const db = openTestDb();
  migrate(db);
  let read = 0;
  const counting = { ...db, getAllSync: <T>(sql: string, params: any[]) => {
    const rows = db.getAllSync<T>(sql, params);
    read += rows.length;
    return rows;
  } };
  const changes: boolean[] = [];
  const s = createStore(counting, () => 'hike', (onlyPoints) => changes.push(onlyPoints));
  const id = s.startHike('H', 0);
  expect(s.track(id)).toEqual([]);
  const at = (i: number) => fix(47 + i / 10_000, i * 10_000);
  s.addFixes(Array.from({ length: 500 }, (_, i) => at(i)));
  const before = s.track(id);
  expect(before).toHaveLength(500);
  expect(s.track(id)).toBe(before); // nothing new, so nothing to draw

  read = 0;
  s.addFixes([at(500)]);
  expect(s.track(id)).toHaveLength(501);
  expect(read).toBeLessThan(160);
  expect(before).toHaveLength(500);
  expect(s.track(id)).toEqual(s.hikePoints(id));
  expect(changes).toEqual([false, true, true]);

  // Any other change could have replaced the points, for example a restored backup.
  s.restore([{ type: 'hike', data: { hike: s.getHike(id)!, points: before.slice(0, 3) } }]);
  expect(s.track(id)).toHaveLength(3);
  expect(s.track('other')).toEqual([]);
  s.deleteHike(id);
  expect(s.track(id)).toEqual([]);
});

test('the list of routes shows the same as the routes, without their points', () => {
  const s = testStore();
  fill(s);
  const [route] = s.routes();
  const { id, name, days, distance, ascent, descent, sport, updatedAt } = route;
  expect(s.routeList()).toEqual([{ id, name, days, distance, ascent, descent, sport, updatedAt }]);
});

test('what GPS measured stays beside the line and beside the better heights', () => {
  const db = openTestDb();
  migrate(db);
  let n = 0;
  const s = createStore(db, () => `id${++n}`);
  const id = s.startHike('H', 0);
  const point = (i: number) => ({ ...fix(47 + i / 10_000, i * 10_000 + 1000), lng: 11 + (i % 2) / 10_000, ele: 500 + i, baro: 400 + i });
  s.addFixes(Array.from({ length: 60 }, (_, i) => point(i)));
  expect(s.hikePoints(id)[7]).toMatchObject({ accuracy: 5, baro: 407 });
  s.finishHike(id, 700_000);
  expect(s.getHike(id)!.ascent).toBe(59);
  s.setGround(id, Array.from({ length: 60 }, (_, i) => 700 + i));
  expect(s.getHike(id)!.ascent).toBeCloseTo(59, 0);
  expect(s.hikePoints(id)[7].ele).toBeCloseTo(707, 0);
  // It jumped 8 m to the right and back each time. The line goes through the middle.
  expect(s.hikePoints(id)[30].lat).toBeCloseTo(point(30).lat, 5);
  expect(s.hikePoints(id)[30].lng).toBeCloseTo(11.00005, 5);
  expect(s.hikePoints(id)[31].lng).toBeCloseTo(11.00005, 5);
  const { lat, lng } = point(7);
  expect(db.getAllSync<object>('SELECT gpsEle, gpsLat, gpsLng FROM trackPoints ORDER BY id', [])[7]).toEqual({ gpsEle: 507, gpsLat: lat, gpsLng: lng });
});

test('the line is the same whether positions come one by one, in parts or all at once', () => {
  const fixes = Array.from({ length: 300 }, (_, i) => ({
    ...fix(47 + (i * 5 + 6 * Math.sin(i * 1.3)) / 111195, i * 4000), lng: 11 + (20 * Math.sin(i / 15) + 5 * Math.cos(i * 2.1)) / 75834,
    accuracy: 5 + (i % 9), speed: 1.3, speedAccuracy: 0.3, course: (Math.atan2((20 / 15) * Math.cos(i / 15), 5) * 180) / Math.PI + (i % 5), courseAccuracy: 15,
  })).map((f) => ({ ...f, course: (f.course + 360) % 360 }));
  const line = cleanLine(fixes);
  for (const size of [1, 7, 60, 300]) {
    const s = testStore();
    const id = s.startHike('H', 0);
    for (let i = 0; i < 300; i += size) {
      s.addFixes(fixes.slice(i, i + size));
      s.track(id);
    }
    const points = s.track(id);
    expect(points).toEqual(s.hikePoints(id));
    points.forEach((p, i) => expect(distance(p, line[i])).toBeLessThan(0.1));
  }
});

test('a pause ends one line, and the next one starts on its own', () => {
  const s = testStore();
  const id = s.startHike('H', 0);
  const walk = (from: number, start: number) =>
    Array.from({ length: 40 }, (_, i) => ({ ...fix(47 + (from + i * 5) / 111195, start + i * 4000), speed: 1.25, speedAccuracy: 0.3, course: 0, courseAccuracy: 12 }));
  s.addFixes(walk(0, 1000));
  const first = s.hikePoints(id);
  s.pauseHike(id, 200_000);
  s.resumeHike(id, 900_000);
  s.addFixes(walk(5000, 901_000));
  const points = s.hikePoints(id);
  expect(points.slice(0, 40)).toEqual(first);
  expect(points[40].lat).toBeCloseTo(47 + 5000 / 111195, 5);
});

test('routes with old heights are found, but not a GPX file with its own', () => {
  const s = testStore();
  const route = (over: object) =>
    s.saveRoute({ name: 'R', note: '', waypoints: [[11, 47]], overnight: [], days: [], points: [], distance: 5, ascent: 100, descent: 0, ...over });
  const old = route({});
  const none = route({ waypoints: null, ascent: null });
  route({ waypoints: null });
  const good = route({ heights: 1 });
  expect(s.routesWithout(1).sort()).toEqual([old, none].sort());
  expect(s.getRoute(good)!.heights).toBe(1);
  expect(s.routeTime(good)).toBe(s.getRoute(good)!.updatedAt);
  expect(s.routeTime('nothing')).toBeNull();
});

test('lists change their place, also those made in the same moment, and the order survives a sync', () => {
  const s = testStore();
  const names = () => s.lists().map((l) => l.name).join(' ');
  s.lists().slice(1).forEach((l) => s.deleteList(l.id));
  const a = s.lists()[0].id;
  s.saveList({ id: a, name: 'A', emoji: '1', color: 'c' });
  const at = (name: string) => ({ list: name, name: 'P', note: '', lat: 47, lng: 8, link: null, rough: null });
  s.addPlaces([at('B'), at('C')]);
  expect(names()).toBe('A B C');
  const [, b, c] = s.lists().map((l) => l.id);
  s.moveList(c, -1);
  expect(names()).toBe('A C B');
  s.moveList(b, 1); // Already the last one.
  s.moveList(a, 1);
  expect(names()).toBe('C A B');
  expect(new Set(s.lists().map((l) => l.createdAt)).size).toBe(3);
  expect(s.places()).toHaveLength(2);
});

test('several places move to another list at once', () => {
  const s = testStore();
  const [from, to] = s.lists().map((l) => l.id);
  const ids = [1, 2, 3].map((n) => s.savePlace({ listId: from, name: `P${n}`, note: '', lat: 47, lng: 8, link: null, rough: null }));
  const before = s.getPlace(ids[2])!;
  s.movePlaces([ids[0], ids[1], 'gone'], to);
  expect(s.places().filter((p) => p.listId === to).map((p) => p.name).sort()).toEqual(['P1', 'P2']);
  expect(s.getPlace(ids[2])).toEqual(before);
});

test('runs and rides: everything from before is a hike, and a wrong one can be changed', async () => {
  const s = testStore();
  const id = s.startHike('20261231_Ride', new Date(2026, 11, 31, 9).getTime(), null, 'ride');
  const start = s.getHike(id)!.startedAt;
  // 40 m in 60 s: a stop on a bike, but a slow walk on foot.
  s.addFixes([[0, 0, 5], [100, 20, 5], [200, 40, 1], [240, 100, 1], [340, 120, 5]].map(([m, sec, speed]) => ({ ...fix(47 + m / 111195, start + sec * 1000), speed, course: 0 })));
  s.finishHike(id, start + 130_000);
  expect(s.getHike(id)!.movingMs / 1000).toBeCloseTo(68, -1);
  s.setSport(id, 'run');
  expect(s.getHike(id)).toMatchObject({ sport: 'run', name: '20261231_Run', movingMs: 120_000 });
  s.saveHikeText(id, 'Evening', '');
  s.setSport(id, 'hike');
  expect(s.getHike(id)).toMatchObject({ sport: 'hike', name: 'Evening' });

  s.setSport(id, 'ride');
  const old = s.startHike('H', start + 200_000);
  s.finishHike(old, start + 300_000);
  // It is in the backup, and in what other devices get.
  const reader = createBackupReader(() => {});
  (await all(backupLines(s, () => null))).forEach((l) => reader.line(l));
  const other = testStore();
  other.restore(reader.finish().map((r) => (r.type === 'hike' && r.data.hike.id === old ? { ...r, data: { ...r.data, hike: { ...r.data.hike, sport: undefined } } } : r)));
  expect(other.hikes().map((h) => h.sport)).toEqual([null, 'ride']);
  const third = testStore();
  third.merge(s.newerThan(third.syncState()).map((read) => read()!), []);
  expect(third.getHike(id)!.sport).toBe('ride');
});
