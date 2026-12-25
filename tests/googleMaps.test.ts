import { strToU8, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import { distance } from '../src/lib/geo';
import { NEAR, parseCsv, placeNumber, readExport, readLink, searchNames, sortOut, type SavedPlace } from '../src/lib/googleMaps';
import { cellCentre } from '../src/lib/s2';
import { testStore } from './helpers';

const EIFFEL = 'https://www.google.com/maps/place/Eiffel+Tower/data=!4m2!3m1!1s0x47e66e2964e34e2d:0x8ddca9ee380ef7e0';

test('codes in links are near the place, but not exact', () => {
  const sights: [string, number, number][] = [
    ['47e66e2964e34e2d', 48.85837, 2.29448],
    ['132f61b6532013ad', 41.89021, 12.49223],
    ['6b12ae665e892fdd', -33.85678, 151.2153],
  ];
  for (const [code, lat, lng] of sights) expect(distance(cellCentre(code)!, { lat, lng })).toBeLessThan(NEAR);
  expect(cellCentre('zz')).toBeNull();
  expect(readLink(EIFFEL)).toMatchObject({ at: null, near: { lat: expect.closeTo(48.86, 1) } });
});

test('links with coordinates are exact', () => {
  const at = { lat: 46.5, lng: -8.25 };
  expect(readLink('https://www.google.com/maps/search/46.5,-8.25').at).toEqual(at);
  expect(readLink('http://maps.google.com/?q=46.5%2C-8.25').at).toEqual(at);
  expect(readLink('https://www.google.com/maps/place/X/@1.0,2.0,17z/data=!3d46.5!4d-8.25').at).toEqual(at);
  expect(readLink('http://maps.google.com/?cid=123').near).toBeNull();
  expect(readLink('https://www.google.com/maps/place/100%').at).toBeNull();
});

test('CSV with quotes and line breaks', () => {
  expect(parseCsv('a,"b ""c"", d\ne"\r\n\r\nf,')).toEqual([['a', 'b "c", d\ne'], ['f', '']]);
});

test('reads a ZIP by content, whatever the language', () => {
  const zip = zipSync({
    'Takeout/Gespeichert/Hütten.csv': strToU8(`\uFEFFTitel,Notiz,URL,Tags,Kommentar\n,,,,\n"Berghaus, alt",Schön,${EIFFEL},,Früh da sein\nWebseite,,https://example.com,,\n`),
    'Takeout/Maps/Saved Places.json': strToU8(JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { geometry: { coordinates: [8, 46.6] }, properties: { google_maps_url: 'http://maps.google.com/?cid=1', location: { name: 'Faulhorn' } } },
        { geometry: { coordinates: [0, 0] }, properties: { google_maps_url: 'http://maps.google.com/?cid=2', location: { name: 'Nowhere' } } },
      ],
    })),
    'Takeout/Maps/Reviews.json': strToU8(JSON.stringify({
      type: 'FeatureCollection',
      features: [{ geometry: { coordinates: [8, 46.6] }, properties: { five_star_rating_published: 5, location: { name: 'Café' } } }],
    })),
    'Takeout/other.json': strToU8('{"a": 1}'),
    'Takeout/broken.json': strToU8('{"a'),
  });
  const { places } = readExport('takeout.zip', zip);
  expect(places.map((p) => [p.list, p.name, p.note, !!p.at, !!p.near])).toEqual([
    ['Hütten', 'Berghaus, alt', 'Schön\nFrüh da sein', false, true],
    ['Saved Places', 'Faulhorn', '', true, true],
    ['Saved Places', 'Nowhere', '', false, false],
  ]);
});

test('a place without a link counts too, a web page does not', () => {
  const csv = 'Titel,Notiz,URL,Tags,Kommentar\nHütte ohne Link,,,,\nWebseite,,https://example.com,,\n,,,,\nSee,,https://maps.google.com/?cid=7,,\n';
  expect(readExport('Liste.csv', strToU8(csv)).places.map((p) => [p.name, p.url])).toEqual([['Hütte ohne Link', ''], ['See', 'https://maps.google.com/?cid=7']]);
});

test('a list gets the exact spot of a place that has a star too', () => {
  expect(placeNumber(EIFFEL)).toBe(BigInt('0x8ddca9ee380ef7e0').toString());
  expect(placeNumber('https://www.google.com/maps/place/X/data=!4m2!3m1!1s0x0:0x0')).toBeNull();
  const zip = zipSync({
    'Saved/Paris.csv': strToU8(`Title,Note,URL\nEiffel Tower,,${EIFFEL}\n`),
    'Maps/Saved Places.json': strToU8(JSON.stringify({
      type: 'FeatureCollection',
      features: [{ geometry: { coordinates: [2.29448, 48.85837] }, properties: { google_maps_url: `http://maps.google.com/?cid=${placeNumber(EIFFEL)}`, location: { name: 'Tour Eiffel' } } }],
    })),
  });
  expect(readExport('t.zip', zip).places.map((p) => [p.list, p.inList, p.at])).toEqual([
    ['Paris', true, { lat: 48.85837, lng: 2.29448 }],
    ['Saved Places', false, { lat: 48.85837, lng: 2.29448 }],
  ]);
});

/** Does what the import page does. */
function importInto(s: ReturnType<typeof testStore>, file: string, csv: string) {
  const names = new Map(s.lists().map((l) => [l.id, l.name]));
  const saved: SavedPlace[] = s.places().map((p) => ({ ...p, list: names.get(p.listId)! }));
  const sorted = sortOut(readExport(file, strToU8(csv)).places, saved);
  s.addPlaces(sorted.add.map((p) => ({ list: p.list, name: p.name, note: p.note, link: p.url, rough: p.at ? null : 1, ...(p.at ?? p.near)! })));
  s.setSpots(sorted.fix.map(({ id, at }) => ({ id, from: s.getPlace(id)!, at })));
  return [sorted.add.length, sorted.fix.length, sorted.lost.length];
}

test('keeps all lists, and importing again adds nothing', () => {
  const s = testStore();
  const csv = 'Title,Note,URL\nA,,"https://www.google.com/maps/search/46.5,8.2"\nA again,,"https://www.google.com/maps/search/46.5,8.2"\nB,,"https://www.google.com/maps/search/46.6,8.2"\n';
  expect(importInto(s, 'want to go.csv', csv)).toEqual([2, 0, 0]);
  expect(s.places().map((p) => [p.name, p.listId])).toEqual(expect.arrayContaining([['A', 'want-to-go'], ['B', 'want-to-go']]));
  expect(importInto(s, 'Want to go.csv', csv)).toEqual([0, 0, 0]);
  expect(importInto(s, 'Other.csv', csv)).toEqual([2, 0, 0]);
  expect(importInto(s, 'Third.csv', csv)).toEqual([2, 0, 0]);
  // New lists look different on the map.
  expect(s.lists().map((l) => l.name).slice(3)).toEqual(['Other', 'Third']);
  expect(new Set(s.lists().map((l) => l.emoji)).size).toBe(5);
});

test('saves places that are only roughly known, and corrects them later', () => {
  const s = testStore();
  const other = EIFFEL.replace('8ddca9ee380ef7e0', '8ddca9ee380ef7e1');
  const csv = `Title,Note,URL\nEiffel Tower,,${EIFFEL}\nEiffel Tower,the shop,${other}\nNowhere,,http://maps.google.com/?cid=5\n`;
  expect(importInto(s, 'Paris.csv', csv)).toEqual([2, 0, 1]);
  expect(importInto(s, 'Paris.csv', csv)).toEqual([0, 0, 1]);
  const tower = s.places().find((p) => !p.note)!;
  expect(tower).toMatchObject({ rough: 1, link: EIFFEL });
  // The search did not find it, but the next export has its location.
  s.setSpots([{ id: tower.id, from: tower, at: null }]);
  expect(s.getPlace(tower.id)).toMatchObject({ rough: 2, lat: tower.lat });
  expect(importInto(s, 'Paris.csv', `Title,Note,URL\nEiffel Tower,,${EIFFEL}!3d48.85837!4d2.29448\n`)).toEqual([0, 1, 0]);
  expect(s.getPlace(tower.id)).toMatchObject({ rough: null, lat: 48.85837, lng: 2.29448 });
  // Someone moved it meanwhile, so an old answer no longer counts.
  s.setSpots([{ id: tower.id, from: tower, at: { lat: 1, lng: 1 } }]);
  expect(s.getPlace(tower.id)).toMatchObject({ lat: 48.85837 });
});

test('places saved before links were kept are recognized by name and distance', () => {
  const s = testStore();
  s.addPlaces([{ list: 'Paris', name: 'eiffel tower', note: '', lat: 48.85837, lng: 2.29448 }]);
  expect(importInto(s, 'Paris.csv', `Title,Note,URL\nEiffel Tower,,${EIFFEL}\nTrocadéro,,${EIFFEL.replace('f7e0', 'f7e2')}\n`)).toEqual([1, 0, 0]);
});

test('names without slogans and towns', () => {
  expect(searchNames('Harder Kulm - Top of Interlaken')).toEqual(['Harder Kulm - Top of Interlaken', 'Harder Kulm']);
  expect(searchNames('Hotel Alpina, Grindelwald')).toEqual(['Hotel Alpina, Grindelwald', 'Hotel Alpina']);
  expect(searchNames('Aescher-Wildkirchli')).toEqual(['Aescher-Wildkirchli']);
});

test('says which lists it could not read', () => {
  const pages = 'Title,Note,URL,Tags,Comment\n,,,,\nA page,,https://example.com/a,,\nAnother,,https://example.com/b,,\n';
  const huts = 'Title,Note,URL,Tags,Comment\nHut,,https://maps.google.com/?cid=7,,\n';
  const zip = zipSync({ 'Takeout/Saved/Reading.csv': strToU8(pages), 'Takeout/Saved/Huts.csv': strToU8(huts), 'Takeout/Saved/Empty.csv': strToU8('Title,Note,URL,Tags,Comment\n') });
  const { places, unread } = readExport('t.zip', zip);
  expect(places).toHaveLength(1);
  expect(unread).toEqual([{ list: 'Reading', rows: 2, site: 'example.com' }]);
});
