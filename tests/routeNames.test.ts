import { beforeEach, expect, test, vi } from 'vitest';
import { osmKindUrl, readNearestName, readTown } from '../src/lib/osmSearch';
import { isUnnamed, nameTitle, readSwissName, swissNamesUrl, tripName, unnamed } from '../src/lib/routeNames';
import type { LngLat } from '../src/lib/types';
import { testStore } from './helpers';

let store: ReturnType<typeof testStore>;
const asked: string[] = [];
let answer: (url: string) => unknown = () => ({ results: [] });
vi.mock('../src/data', () => ({ get store() { return store; } }));
vi.mock('../src/services/request', () => ({
  APP_NAME: undefined,
  getJson: async (url: string) => {
    asked.push(url);
    return answer(url);
  },
}));

const DAY = new Date(2026, 11, 4, 0, 5).getTime();
const summit = { lat: 46.6748, lng: 7.9991 };
const village: LngLat = [8.0413, 46.6243];

/** Metres on the map of the web, which are longer than real ones in the Alps. */
const [west, south, east, north] = new URL(swissNamesUrl(summit)).searchParams.get('geometry')!.split(',').map(Number);
const middle = [(west + east) / 2, (south + north) / 2];
const metre = (east - west) / 600;
const thing = (objektart: string, name: string, far: number, status = 'offiziell') => ({
  properties: { objektart, name, status }, geometry: { type: 'MultiPoint', coordinates: [[middle[0] + far * metre, middle[1]]] },
});
const read = (...results: unknown[]) => readSwissName({ results }, summit);

beforeEach(() => {
  store = testStore();
  asked.length = 0;
});

test('names a route after its day, start and end', () => {
  expect(tripName(DAY, 'Grindelwald', 'Faulhorn')).toBe('20261204_Grindelwald-Faulhorn');
  expect(tripName(DAY, 'Grindelwald', 'Grindelwald')).toBe('20261204_Grindelwald');
  expect(tripName(DAY, null, 'Faulhorn')).toBe('20261204_Faulhorn');
  expect(unnamed(DAY, 'Route')).toBe('20261204_Route');
  expect(isUnnamed('20261204_Route')).toBe(true);
  expect(isUnnamed('20261204_Route-Faulhorn')).toBe(false);
  expect(isUnnamed('My Route')).toBe(false);
  expect(isUnnamed(unnamed(DAY, 'Hike'))).toBe(true);
});

test('prefers the name a hiker would use', () => {
  expect(read(thing('Gebaeude', 'Berghotel Faulhorn', 5), thing('Alpiner Gipfel', 'Faulhorn', 34))).toBe('Faulhorn');
  expect(read(thing('Flurname swisstopo', 'Gassenboden', 20), thing('Gebaeude', 'Hut', 90))).toBe('Hut');
  expect(read(thing('Flurname swisstopo', 'Gassenboden', 20))).toBe('Gassenboden');
});

test('skips far lakes, other languages and things that are no places', () => {
  expect(read(thing('See', 'Bodensee', 200), thing('Haltestelle Bus', 'Stop', 200))).toBe('Stop');
  expect(read(thing('Gipfel', 'Schwarzhoren', 200), thing('Tal', 'Rychenbachtal', 0))).toBe('Schwarzhoren');
  expect(read(thing('Ort', 'Lucerna', 0, 'informell'), thing('Ort', 'Luzern', 10))).toBe('Luzern');
  expect(read(thing('Fliessgewaesser', 'Milibach', 1))).toBeNull();
  expect(() => readSwissName({}, summit)).toThrow();
});

test('inside a village counts as no distance, next to a lake does not', () => {
  const square = (far: number) => [[-far, -far], [far, -far], [far, far], [-far, far], [-far, -far]].map(([x, y]) => [middle[0] + x * metre, middle[1] + y * metre]);
  const area = (objektart: string, name: string, coordinates: unknown) => ({ properties: { objektart, name, status: 'offiziell' }, geometry: { type: 'MultiPolygon', coordinates } });
  expect(read(thing('See', 'Ceresio', 10), area('Ort', 'Lugano', [[square(900)]]))).toBe('Lugano');
});

test('reads names of OpenStreetMap', () => {
  // The better known summit comes first, but the nearer one counts.
  const peaks = [{ lat: '46.6770', lon: '7.9991', name: 'Known' }, { lat: '46.6749', lon: '7.9992', name: 'Faulhorn' }];
  expect(readNearestName(peaks, summit, 300)).toBe('Faulhorn');
  expect(readNearestName([{ ...peaks[1], name: '' }, peaks[0]], summit, 300)).toBe('Known');
  expect(readNearestName(peaks.slice(0, 1), summit, 150)).toBeNull();
  expect(readNearestName({ error: 'x' }, summit, 150)).toBeNull();
  expect(readTown({ address: { hamlet: 'Les Plans', town: 'Chamonix-Mont-Blanc', state: 'x' } })).toBe('Chamonix-Mont-Blanc');
  expect(readTown({ address: { hamlet: 'Rieß', county: 'x' } })).toBe('Rieß');
  expect(readTown({ error: 'Unable to geocode' })).toBeNull();
  const url = new URL(osmKindUrl('natural=peak', summit, 300)).searchParams;
  expect([url.get('q'), url.get('bounded'), url.get('limit')]).toEqual(['[natural=peak]', '1', '5']);
});

const plan = (name: string, waypoints: LngLat[], id?: string) =>
  store.saveRoute({
    id, name, note: '', waypoints, overnight: [], days: [{ end: 1, distance: 1, ascent: 0, descent: 0 }],
    points: waypoints.map(([lng, lat]) => ({ lng, lat, ele: null })), distance: 1, ascent: 0, descent: 0, createdAt: DAY,
  });
const UP: LngLat[] = [village, [summit.lng, summit.lat]];
/** swisstopo only knows the summit, so the village comes from OpenStreetMap. */
const both = (url: string) =>
  url.includes('/reverse') ? { address: { village: 'Grindelwald' } }
  : url.includes('/search') ? []
  : { results: [thing('Alpiner Gipfel', 'Faulhorn', 5)] };

test('a new route gets its name, a typed one stays', async () => {
  const { nameRoute, nameToSave } = await import('../src/services/names');
  answer = both;
  store.addPlaces([{ list: 'Test', name: 'Home', note: '', lng: village[0], lat: village[1] }]);
  const id = plan(nameToSave(null, UP).replace(/^\d+/, '20261204'), UP);
  await nameRoute(id);
  expect(store.getRoute(id)!.name).toBe('20261204_Home-Faulhorn');
  expect(asked).toHaveLength(1); // Saved places need no question.
  await nameRoute(id);
  expect(asked).toHaveLength(1);

  const route = store.getRoute(id)!;
  expect(nameToSave(route, UP)).toBe(route.name);
  expect(nameToSave(route, [village, [8, 46.7], UP[1]])).toBe(route.name);
  expect(nameToSave(route, [village, [8, 46.7]])).toBe('20261204_Route');
  store.saveRoute({ ...route, name: '20261204_Mine' });
  expect(nameToSave(store.getRoute(id), [village, [8, 46.7]])).toBe('20261204_Mine');
});

test('without a connection the route keeps its day and is named later', async () => {
  const { nameRoute } = await import('../src/services/names');
  const id = plan('20261204_Route', UP);
  answer = () => { throw new Error('offline'); };
  await expect(nameRoute(id)).rejects.toThrow('offline');
  expect(store.getRoute(id)!.name).toBe('20261204_Route');
  answer = both;
  await nameRoute(id);
  expect(store.getRoute(id)!.name).toBe('20261204_Grindelwald-Faulhorn');
});

test('a name that is typed while the answer is on its way wins', async () => {
  const { nameRoute } = await import('../src/services/names');
  // Somewhere that was not asked for before, because the app remembers the answers.
  const id = plan('20261204_Route', [[village[0] + 0.001, village[1]], UP[1]]);
  answer = (url) => {
    store.saveRoute({ ...store.getRoute(id)!, name: 'Mine' });
    return both(url);
  };
  await nameRoute(id);
  expect(store.getRoute(id)!.name).toBe('Mine');
});

test('a hike is named once it is finished', async () => {
  const { nameHike } = await import('../src/services/names');
  answer = both;
  const id = store.startHike('20261204_Hike', DAY);
  const walk = (spots: LngLat[]) => store.addFixes(spots.map(([lng, lat], i) => ({ lat, lng, ele: 1, accuracy: 5, t: DAY + i * 3_600_000 })), () => true);
  walk(UP);
  await nameHike(id);
  expect(asked).toHaveLength(0);
  store.finishHike(id, DAY + 7_200_000);
  await nameHike(id);
  expect(store.getHike(id)!.name).toBe('20261204_Grindelwald-Faulhorn');
});

test('a hike without a position keeps its day', async () => {
  const { nameHike } = await import('../src/services/names');
  const id = store.startHike('20261204_Hike', DAY);
  store.finishHike(id, DAY + 1000);
  await nameHike(id);
  expect(store.getHike(id)!.name).toBe('20261204_Hike');
  expect(asked).toHaveLength(0);
});

test('the title of a window shows both ends of a hike, and its day apart', () => {
  const [first, faulhorn] = [{ lat: 46.6593, lng: 8.0538 }, { lat: 46.6748, lng: 7.9991 }];
  const day = new Date(2026, 11, 24).getTime();
  expect(nameTitle('20261224_First-Faulhorn', [first, faulhorn])).toEqual({ title: 'First – Faulhorn', day });
  // A hyphen that belongs to a place stays.
  expect(nameTitle('20261224_Garmisch-Partenkirchen', [first, faulhorn, first])).toEqual({ title: 'Garmisch-Partenkirchen', day });
  expect(nameTitle('20261224_Saint-Gervais-Chamonix', [first, faulhorn]).title).toBe('Saint-Gervais-Chamonix');
  expect(nameTitle('My own name', [first, faulhorn])).toEqual({ title: 'My own name', day: null });
  expect(nameTitle('20261224_Hike', [])).toEqual({ title: 'Hike', day });
});

test('what was asked once is not asked again', async () => {
  const { nameOf } = await import('../src/services/names');
  answer = both;
  const spot = { lat: village[1] + 0.002, lng: village[0] };
  const names = await Promise.all([nameOf(spot), nameOf(spot)]);
  const questions = asked.length;
  expect([...names, await nameOf(spot)]).toEqual(['Grindelwald', 'Grindelwald', 'Grindelwald']);
  expect(asked).toHaveLength(questions);
  const once = new Set(asked);
  expect(once.size).toBe(questions);
});
