import { expect, test } from 'vitest';
import file from '../assets/railways.json';
import { railwayLines } from '../src/lib/railways';

const { features } = railwayLines(file);
const lines = features.map((f) => ({ main: f.properties!.main as boolean, at: (f.geometry as GeoJSON.LineString).coordinates }));
const near = ([lng, lat]: number[], main?: boolean) =>
  lines.some((l) => (main === undefined || l.main === main) && l.at.some(([x, y]) => Math.hypot((x - lng) * 0.68, y - lat) * 111 < 2));

test('the file of railways holds whole lines in its area', () => {
  expect(lines.length).toBeGreaterThan(5000);
  for (const { at } of lines) {
    expect(at.length).toBeGreaterThan(1);
    // Lines may reach a little over the edge.
    expect(at.every(([lng, lat]) => lng > -7 && lng < 21 && lat > 40 && lat < 57)).toBe(true);
  }
});

test('main lines and small ones are told apart', () => {
  // Stations at Göschenen, Frutigen and Olten, and at Kleine Scheidegg, Furka and Pontresina.
  for (const place of [[8.589, 46.665], [7.651, 46.589], [7.908, 47.352]]) expect(near(place, true)).toBe(true);
  for (const place of [[7.961, 46.585], [8.42, 46.58], [9.896, 46.491]]) {
    expect(near(place, false)).toBe(true);
    expect(near(place, true)).toBe(false);
  }
});

test('there is nothing where no train runs', () => {
  // The Finsteraarhorn and the Lac d'Emosson.
  for (const place of [[8.126, 46.537], [6.91, 46.08]]) expect(near(place)).toBe(false);
});
