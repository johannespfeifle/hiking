import { expect, test } from 'vitest';
import { trackFilter } from '../src/lib/geo';
import { pack, unpack } from '../src/lib/signal';
import { runSync, type Pipe } from '../src/lib/sync';
import { testStore } from './helpers';

let clock = 1_800_000_000_000;
Date.now = () => (clock += 1000);

const device = (name: string) => ({ store: testStore(name), files: new Map<string, string>() });
type Device = ReturnType<typeof device>;

function pipes(cutAfter = Infinity): [Pipe, Pipe] {
  const ends = [0, 1].map(() => ({ text: (_: string) => {}, close: (_: Error) => {} }));
  let count = 0;
  const make = (me: number): Pipe => ({
    async send(text) {
      if (++count > cutAfter) return ends.forEach((e) => e.close(new Error('lost')));
      setTimeout(() => ends[1 - me].text(text));
    },
    receive(text, close) {
      ends[me] = { text, close };
    },
  });
  return [make(0), make(1)];
}
async function sync(a: Device, b: Device, cutAfter?: number) {
  const p = pipes(cutAfter);
  const photos = ({ files }: Device) => ({
    read: async (f: string) => files.get(f) ?? null,
    write: async (f: string, data: string) => void files.set(f, data),
    remove: (f: string) => void files.delete(f),
  });
  return Promise.allSettled([runSync(a.store, p[0], photos(a)), runSync(b.store, p[1], photos(b))]);
}
const place = (name: string, listId = 'favourites') => ({ listId, name, note: 'ä🏔', lat: 47, lng: 8 });
const names = (d: Device) => d.store.places().map((p) => p.name).sort();
const same = (a: Device, b: Device) => {
  expect(a.store.syncState().times).toEqual(b.store.syncState().times);
  expect([...a.files].sort()).toEqual([...b.files].sort());
};

test('both devices end up with everything, and a second sync sends nothing', async () => {
  const [a, b] = [device('a'), device('b')];
  const p = a.store.savePlace(place('A'));
  a.store.addPhoto(p, 'x.jpg');
  a.files.set('x.jpg', 'QUJD');
  b.store.savePlace(place('B', b.store.saveList({ name: 'Huts', emoji: 'x', color: 'y' })));
  const hike = b.store.startHike('H', 1000);
  b.store.addFixes([1, 2].map((i) => ({ lat: 47 + i / 1e4, lng: 8, ele: 5, accuracy: 5, t: i * 10_000 })), trackFilter());
  b.store.finishHike(hike, 30_000);
  const running = b.store.startHike('running', 40_000);
  const result = await sync(a, b);
  expect(result.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  expect(names(a)).toEqual(['A', 'B']);
  expect(names(b)).toEqual(['A', 'B']);
  expect(a.store.hikePoints(hike)).toHaveLength(2);
  expect(a.store.getHike(running)).toBeNull();
  same(a, b);
  expect((await sync(a, b)).map((r: any) => r.value)).toEqual([{ sent: 0, received: 0 }, { sent: 0, received: 0 }]);
});

test('the newest edit wins, and deletions travel', async () => {
  const [a, b] = [device('a'), device('b')];
  const p = a.store.savePlace(place('old'));
  const gone = a.store.savePlace(place('gone'));
  a.store.addPhoto(gone, 'g.jpg');
  a.files.set('g.jpg', 'QUJD');
  await sync(a, b);
  a.store.savePlace({ ...a.store.getPlace(p)!, name: 'first' });
  b.store.savePlace({ ...b.store.getPlace(p)!, name: 'second' });
  b.store.deletePlace(gone);
  b.files.delete('g.jpg');
  await sync(a, b);
  expect(names(a)).toEqual(['second']);
  expect(names(b)).toEqual(['second']);
  expect(a.files.size).toBe(0);
  same(a, b);
});

test('an edit after a deletion on the other device brings the entry back', async () => {
  const [a, b] = [device('a'), device('b')];
  const p = a.store.savePlace(place('P'));
  await sync(a, b);
  a.store.deletePlace(p);
  b.store.addPhoto(p, 'n.jpg');
  b.files.set('n.jpg', 'QUJD');
  await sync(a, b);
  expect(names(a)).toEqual(['P']);
  same(a, b);
});

test('a deleted list comes back if the other device put a place in it', async () => {
  const [a, b] = [device('a'), device('b')];
  a.store.deleteList('been-there');
  b.store.savePlace(place('P', 'been-there'));
  await sync(a, b);
  expect(a.store.getPlace(a.store.places()[0].id)!.listId).toBe('been-there');
  same(a, b);
  await sync(b, a);
  same(a, b);
});

test('a lost connection changes nothing', async () => {
  const [a, b] = [device('a'), device('b')];
  const p = a.store.savePlace(place('A'));
  for (const f of ['1.jpg', '2.jpg', '3.jpg']) {
    a.store.addPhoto(p, f);
    a.files.set(f, 'QUJD');
  }
  const result = await sync(a, b, 5);
  expect(result.map((r) => r.status)).toEqual(['rejected', 'rejected']);
  expect(b.store.places()).toEqual([]);
  expect(b.files.size).toBe(0);
  await sync(a, b);
  same(a, b);
});

test('restoring a backup of a deleted entry survives the next sync', async () => {
  const [a, b] = [device('a'), device('b')];
  const p = a.store.savePlace(place('P'));
  const backup = { type: 'place' as const, data: a.store.getPlace(p)! };
  await sync(a, b);
  a.store.deletePlace(p);
  await sync(a, b);
  a.store.restore([backup]);
  await sync(a, b);
  expect(names(b)).toEqual(['P']);
});

test('sync codes', () => {
  const print = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase()).join(':');
  const sdp = [
    'a=candidate:1 1 udp 2113937151 fe80::1 5001 typ host', 'a=candidate:2 1 UDP 2113937151 192.168.1.7 5000 typ host generation 0',
    'a=candidate:3 1 tcp 1518280447 192.168.1.7 9 typ host tcptype active', 'a=ice-ufrag:ab+/', 'a=ice-pwd:0123456789012345678901ab',
    `a=fingerprint:sha-256 ${print}`,
  ].join('\r\n');
  const code = pack({ type: 'offer', sdp });
  expect(code.length).toBeLessThan(200);
  const back = unpack(code);
  expect(back.type).toBe('offer');
  expect(back.sdp).toContain('192.168.1.7 5000 typ host');
  expect(back.sdp).toContain(print);
  expect(pack(back)).toBe(code);
  expect(() => unpack('https://example.com')).toThrow('not a sync code');
  expect(() => unpack(`${code} evil\r\na=x`)).toThrow('not a sync code');
});
