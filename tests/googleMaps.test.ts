import { strToU8, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import { distance } from '../src/lib/geo';
import { NEAR, onlyNew, parseCsv, readExport, readLink } from '../src/lib/googleMaps';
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
  const places = readExport('takeout.zip', zip);
  expect(places.map((p) => [p.list, p.name, p.note, !!p.at, !!p.near])).toEqual([
    ['Hütten', 'Berghaus, alt', 'Schön\nFrüh da sein', false, true],
    ['Saved Places', 'Faulhorn', '', true, true],
    ['Saved Places', 'Nowhere', '', false, false],
  ]);
});

test('skips known places and adds missing lists', () => {
  const s = testStore();
  const csv = strToU8('Title,Note,URL\nA,,"https://www.google.com/maps/search/46.5,8.2"\nA again,,"https://www.google.com/maps/search/46.5,8.2"\nB,,"https://www.google.com/maps/search/46.6,8.2"\n');
  const save = (file: string) =>
    s.addPlaces(onlyNew(readExport(file, csv), s.places()).map((p) => ({ list: p.list, name: p.name, note: p.note, ...p.at! })));
  save('want to go.csv');
  expect(s.places().map((p) => [p.name, p.listId])).toEqual(expect.arrayContaining([['A', 'want-to-go'], ['B', 'want-to-go']]));
  save('Other.csv');
  expect(s.places()).toHaveLength(2);
  s.addPlaces([{ list: 'New', name: 'C', note: '', lat: 1, lng: 1 }, { list: 'new', name: 'D', note: '', lat: 2, lng: 2 }]);
  expect(s.lists().filter((l) => l.name === 'New')).toHaveLength(1);
});
