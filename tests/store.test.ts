import { expect, test } from 'vitest';
import { backupLines, createBackupReader, createLineSplitter } from '../src/lib/backup';
import { formatBattery } from '../src/lib/format';
import { acceptFix } from '../src/lib/geo';
import { testStore } from './helpers';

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
  s.addFixes([fix(47, 1000), fix(47.0001, 9000)], acceptFix);
  s.finishHike(hike, 10_000);
  return { place, hike };
}

test('recording: pause, resume and finish', () => {
  const s = testStore();
  const id = s.startHike('H', 1000);
  expect(() => s.startHike('second', 1000)).toThrow('already');
  s.addFixes([fix(47.0002, 21_000), fix(47, 1000), fix(47.0001, 11_000), fix(50, 12_000)], acceptFix);
  s.pauseHike(id, 31_000);
  s.addFixes([fix(47.0003, 32_000)], acceptFix); // ignored while paused
  s.resumeHike(id, 100_000);
  s.addFixes([fix(47.0003, 90_000), fix(47.001, 101_000), fix(47.0011, 111_000)], acceptFix);
  s.finishHike(id, 120_000);
  const h = s.getHike(id)!;
  expect(h).toMatchObject({ status: 'finished', activeMs: 50_000, endedAt: 120_000 });
  expect(s.hikePoints(id).map((p) => [p.segment, p.t])).toEqual([
    [0, 1000], [0, 11_000], [0, 21_000], [1, 101_000], [1, 111_000],
  ]);
  expect(h.distance).toBeCloseTo(33.4, 0);
  expect(s.activeHike()).toBeNull();
});

test('battery drain is shown as a rate, unless it is unknown', () => {
  const h = 3600000;
  expect(formatBattery(0.9, 0.78, 4 * h)).toBe('12 % (3.0 %/h)');
  expect(formatBattery(0.9, 0.89, h / 2)).toBe('1 %');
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

test('lists with places, and the last list, cannot be deleted', () => {
  const s = testStore();
  fill(s);
  expect(s.deleteList('favourites')).toBe(false);
  expect(s.deleteList('been-there')).toBe(true);
  expect(s.lists()).toHaveLength(2);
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

test('a failed restore changes nothing', () => {
  const s = testStore();
  const place = { id: 'x', listId: 'missing', name: 'X', note: '', lat: 1, lng: 1, createdAt: 1 };
  const list = { id: 'new', name: 'N', emoji: 'x', color: 'y', createdAt: 1 };
  expect(() => s.restore([{ type: 'list', data: list }, { type: 'place', data: place }])).toThrow();
  expect(s.lists()).toHaveLength(3);
});
