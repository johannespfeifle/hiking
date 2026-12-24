import { expect, test } from 'vitest';
import { bestZoom, boxAround, countTiles } from '../src/lib/tiles';
import { bestConnections, connectionsUrl, parseConnections, parseStops, stopsNearUrl } from '../src/lib/transit';

test('timetable requests', () => {
  expect(stopsNearUrl({ lat: 46.62449, lng: 8.0413 })).toContain('x=46.624&y=8.041&');
  const url = new URL(connectionsUrl('8507000', 'Grindelwald & more', new Date(2026, 11, 24, 7, 5), true));
  expect(Object.fromEntries(url.searchParams)).toEqual({
    from: '8507000', to: 'Grindelwald & more', date: '2026-12-24', time: '07:05', isArrivalTime: '1', limit: '6',
  });
});

test('timetable answers', () => {
  expect(parseStops({ stations: [{ id: null, name: 'Some street' }, { id: '8505226', name: 'Grindelwald', coordinate: { x: 46.6, y: 8 }, distance: 120 }] }))
    .toEqual([{ id: '8505226', name: 'Grindelwald', lat: 46.6, lng: 8, distance: 120 }]);
  const [c, ...rest] = parseConnections({
    connections: [
      { from: { departureTimestamp: 100 }, to: { arrivalTimestamp: 700 }, transfers: 1, sections: [
        { journey: { category: 'IC', number: '61', to: 'Interlaken Ost' }, departure: { station: { name: 'Bern' }, departureTimestamp: 100, platform: '5', delay: 2 }, arrival: { station: { name: 'Interlaken Ost' }, arrivalTimestamp: 500 } },
        { journey: null, walk: { duration: 60 }, departure: { station: { name: 'Interlaken Ost' }, departureTimestamp: 500 }, arrival: { station: { name: 'Bus' }, arrivalTimestamp: 560 } },
      ] },
      { from: {}, to: {} },
    ],
  });
  expect(rest).toEqual([]);
  expect(c).toMatchObject({ departure: 100_000, arrival: 700_000 });
  expect(c.legs.map((l) => [l.line, l.delay, l.platform])).toEqual([['IC 61', 2, '5'], [null, 0, null]]);
  expect(parseConnections({})).toEqual([]);
});

test('saved maps stay small', () => {
  const box = boxAround([{ lat: 46.6, lng: 8 }, { lat: 46.7, lng: 8.1 }], 1000);
  expect(box[0]).toBeCloseTo(7.9869, 3);
  // At zoom 0 the map shows the four images of level 1.
  expect(countTiles([-179, -84, 179, 84], 0, 0)).toBe(4);
  const zoom = bestZoom([box, box], 8, 16, 4000);
  expect(2 * countTiles(box, 8, zoom)).toBeLessThanOrEqual(4000);
  expect(zoom).toBeGreaterThanOrEqual(15);
  expect(bestZoom([[5, 44, 15, 50]], 8, 16, 4000)).toBeLessThan(12);
});

test('connections of other days are left out, and the best comes first', () => {
  const h = 3600000;
  const at = 1000 * h;
  const c = (departure: number, arrival: number) => ({ departure: at + departure * h, arrival: at + arrival * h, transfers: 0, legs: [] });
  const times = (list: { departure: number }[]) => list.map((x) => (x.departure - at) / h);
  expect(times(bestConnections([c(-20, -18), c(-9, -2), c(-3, -1), c(-2, -0.5), c(-1, 0.5)], at, true))).toEqual([-2, -3, -9]);
  expect(times(bestConnections([c(-1, 1), c(2, 3), c(0, 2), c(12, 14)], at, false))).toEqual([0, 2]);
});
