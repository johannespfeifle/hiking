import { expect, test } from 'vitest';
import { findOwn, fit, fullUrl, isSure, rank, readCoordinates, readFull, readSuggestions, suggestUrl } from '../src/lib/search';

const MAP = { lat: 46.66, lng: 8.05 };
const area = (name: string) => [{ name: 'Kanton Bern' }, { name, default: true }];
// Shortened answers of Transitous from December 2026, in its order.
const berliner = [
  { type: 'STOP', name: 'Berliner Tor', lat: 53.553, lon: 10.025, country: 'DE', areas: area('Hamburg'), modes: ['SUBURBAN'] },
  { type: 'PLACE', name: 'Berliner Hof', category: 'hotel_16', lat: 51.216, lon: 6.798, country: 'DE', areas: area('Düsseldorf') },
  { type: 'PLACE', name: 'Berliner Hütte', category: 'alpinehut', lat: 47.0245, lon: 11.812, country: 'AT', areas: area('Mayrhofen') },
];
const horns = [
  { type: 'PLACE', name: 'Hotel Schwarzhorn', category: 'hotel_16', lat: 46.21, lon: 7.71, country: 'CH', areas: area('Turtmann-Unterems') },
  { type: 'PLACE', name: 'Schwarzhorn', category: 'peak_8', lat: 46.84, lon: 9.81, country: 'CH', areas: area('Davos') },
  { type: 'PLACE', name: 'Schwarzhorn', category: 'peak_8', lat: 46.516, lon: 7.762, country: 'CH', areas: area('Kandersteg') },
];
const names = (text: string, answer: unknown, near = MAP) => rank(readSuggestions(answer), text, near).map((h) => `${h.name}: ${h.detail}`);

test('puts huts and summits before hotels and far away stops', () => {
  expect(names('Berliner H', berliner)).toEqual([
    'Berliner Hütte: Hut, Mayrhofen AT', 'Berliner Hof: Hotel, Düsseldorf DE', 'Berliner Tor: Station, Hamburg DE',
  ]);
});

test('puts the nearest of the same name first, and what the person adds decides', () => {
  expect(names('schwarzhorn', horns)[0]).toBe('Schwarzhorn: Summit, Kandersteg CH');
  expect(names('schwarzhorn', horns, { lat: 46.8, lng: 9.8 })[0]).toBe('Schwarzhorn: Summit, Davos CH');
  expect(names('Schwarzhorn Davos', horns)).toEqual(['Schwarzhorn: Summit, Davos CH']);
});

test('is only sure if no other place has the name', () => {
  expect(isSure(rank(readSuggestions(horns), 'schwarzhorn', MAP), 'schwarzhorn')).toBe(false);
  expect(isSure(rank(readSuggestions(berliner), 'berliner hütte', MAP), 'berliner hütte')).toBe(true);
  expect(isSure([], 'x')).toBe(false);
});

test('shows a village and its station, but not a sign with the same name', () => {
  const at = { country: 'CH', areas: area('Grindelwald') };
  const answer = [
    { type: 'STOP', name: 'Grindelwald', lat: 46.6243, lon: 8.0331, modes: ['REGIONAL_RAIL'], ...at },
    { type: 'PLACE', name: 'Grindelwald', category: 'guidepost_14', lat: 46.6244, lon: 8.0335, ...at },
    { type: 'PLACE', name: 'Grindelwald', category: 'village', lat: 46.6239, lon: 8.0364, ...at },
  ];
  expect(names('grindelwald', answer)).toEqual(['Grindelwald: Village, CH', 'Grindelwald: Station, CH']);
});

test('forgives typing errors only if nothing fits', () => {
  expect(names('Schwarzhron', horns)).toHaveLength(3);
  expect(names('Schwarzhorn', [...horns, { ...horns[0], name: 'Schwarzhof' }]).join()).not.toContain('Schwarzhof');
});

test('letters with dots and accents can be written in any way', () => {
  for (const text of ['Mürren', 'murren', 'Muerren']) expect(fit(text, 'Mürren')).toBe(0);
  expect(fit('col du geant', 'Col du Géant')).toBe(0);
});

test('reads the answer of OpenStreetMap', () => {
  const answer = [{ name: 'Faulhorn', category: 'natural', type: 'peak', lat: '46.6748', lon: '7.9991', address: { village: 'Grindelwald', country_code: 'ch' } }];
  expect(readFull(answer)).toEqual([{ name: 'Faulhorn', detail: 'Summit, Grindelwald CH', lat: 46.6748, lng: 7.9991, weight: 0 }]);
  for (const broken of [null, {}, [null], [{}], [{ name: 'x' }]]) {
    expect(readFull(broken)).toEqual([]);
    expect(readSuggestions(broken)).toEqual([]);
  }
});

test('only sends roughly where the map is', () => {
  const near = { lat: 46.66543, lng: 8.05321 };
  expect(suggestUrl('Grosse Sch', near)).toContain('text=Grosse%20Sch&numResults=20&placeBias=2&place=46.67,8.05');
  expect(fullUrl('Hütte', near)).toContain('&viewbox=7.45,47.07,8.65,46.27&q=H%C3%BCtte');
});

test('finds what the person saved', () => {
  const saved = {
    lists: [{ id: 'l', name: 'Want to go', emoji: '🚩' }], places: [{ id: 'p', listId: 'l', name: 'Faulhorn', note: 'Hut on top', lat: 1, lng: 2 }],
    routes: [{ id: 'r', name: 'First to Faulhorn', distance: 6000 }],
    hikes: [{ id: 'h', name: '20261224_Faulhorn', status: 'finished' }, { id: 'now', name: 'Faulhorn', status: 'recording' }],
  } as unknown as Parameters<typeof findOwn>[1];
  expect(findOwn('faulh', saved).map((h) => `${h.own?.id} ${h.detail}`)).toEqual(['p 🚩 Want to go', 'r Planned route, 6.0 km', 'h Recorded hike']);
  expect(findOwn('hut on', saved).map((h) => h.detail)).toEqual(['🚩 Want to go, Hut on top']);
});

test('reads coordinates', () => {
  expect(readCoordinates('46.6749, 7.9993')).toMatchObject({ lat: 46.6749, lng: 7.9993 });
  for (const text of ['Faulhorn', '12', '100.5, 8.1', '46.6749']) expect(readCoordinates(text)).toBeNull();
});
