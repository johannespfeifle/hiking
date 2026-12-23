import { expect, test } from 'vitest';
import { nearest } from '../src/lib/geo';
import { spread, squaresIn, type Box } from '../src/lib/tiles';
import {
  articlesUrl, articleUrl, byLength, parseArticles, parseSummary, SQUARES, summaryUrl, toLanguage, type Article,
} from '../src/lib/wikipedia';

const article = (id: number, lng: number, length: number): Article => ({ id, language: 'de', title: `${id}`, lat: 46.6, lng, length });

const cover = (box: Box) => squaresIn(box, SQUARES, 15);

test('a chosen language wins over the one of the phone', () => {
  expect(toLanguage('fr', 'de-CH')).toBe('fr');
  expect(toLanguage(null, 'de-CH')).toBe('de');
  expect(toLanguage(null, 'pt-BR')).toBe('en');
  expect(toLanguage('xx', '')).toBe('en');
});

test('the map is covered with squares from the middle outwards, unless it shows too much', () => {
  const squares = cover([7.75, 46.5, 8.05, 46.7])!;
  // The middle of the map is inside of the first square.
  const [n, w, s, e] = new URL(articlesUrl('de', squares[0])).searchParams.get('ggsbbox')!.split('|').map(Number);
  expect(n > 46.6 && s < 46.6 && w < 7.9 && e > 7.9).toBe(true);
  expect(new Set(squares).size).toBe(squares.length);
  expect(cover([7.9, 46.6, 7.901, 46.601])).toHaveLength(1);
  expect(cover([5, 45, 11, 48])).toBeNull();
  expect(cover([NaN, NaN, NaN, NaN])).toBeNull();
});

test('squares stay within the area that Wikipedia allows, even at the equator', () => {
  const [square] = cover([10, 0.05, 10.01, 0.06])!;
  const [n, w, s, e] = new URL(articlesUrl('en', square)).searchParams.get('ggsbbox')!.split('|').map(Number);
  expect((n - s) * 111.2 * (e - w) * 111.32).toBeLessThan(400); // km²
});

test('articles are read, without places that are nothing to look at', () => {
  const page = (pageid: number, type: string | null, more = {}) => ({
    pageid, title: `T${pageid}`, length: 100, coordinates: [{ lat: 46.6, lon: 7.9, primary: true, type }], ...more,
  });
  const body = { query: { pages: [
    page(1, 'landmark'), page(2, null), page(3, 'adm3rd'), page(4, 'railwaystation'), page(5, 'mountain'), page(6, 'city'),
    page(7, 'landmark', { coordinates: undefined }), page(8, null, { title: 'Mürren railway station' }), page(9, null, { title: 'Bahnhof Wengen' }),
  ] } };
  expect(parseArticles(body, 'de').map((a) => a.id)).toEqual([1, 2, 5, 6]);
  expect(parseArticles(body, 'de')[0]).toEqual({ id: 1, language: 'de', title: 'T1', lat: 46.6, lng: 7.9, length: 100 });
  expect(parseArticles({ batchcomplete: true }, 'de')).toEqual([]);
  expect(() => parseArticles({ error: { code: 'toobig' } }, 'de')).toThrow('could not be read');
});

test('close articles give way to the longest one until the map is zoomed in', () => {
  const all = [article(1, 7.9, 10), article(2, 7.901, 500), article(3, 7.95, 1)];
  expect(spread(byLength(all), 11).map((a) => a.id)).toEqual([2, 3]);
  expect(spread(byLength(all), 17).map((a) => a.id)).toEqual([2, 1, 3]);
});

test('a finger finds the nearest article within its reach', () => {
  const all = [article(1, 7.9, 10), article(2, 7.91, 10)];
  expect(nearest(all, [7.9092, 46.6], 13)).toBe(1);
  expect(nearest(all, [7.9092, 46.6], 17)).toBe(-1);
  expect(nearest([null, all[1]], [7.9, 46.6], 13)).toBe(-1);
});

test('a summary works with and without a picture', () => {
  const page = { pageid: 1, extract: ' A fall.\nIt  falls.' };
  expect(parseSummary({ query: { pages: [page] } })).toEqual({ text: 'A fall. It falls.', about: '', image: null });
  const thumbnail = { source: 'https://upload.wikimedia.org/x.jpg', width: 330, height: 220 };
  expect(parseSummary({ query: { pages: [{ ...page, description: 'waterfall', thumbnail }] } })).toMatchObject({
    about: 'waterfall', image: thumbnail.source,
  });
  expect(() => parseSummary({ query: { pages: [{ pageid: 1, missing: true }] } })).toThrow('not found');
  expect(new URL(summaryUrl(article(7, 8, 1))).searchParams.get('pageids')).toBe('7');
  expect(articleUrl({ ...article(7, 8, 1), title: 'Grosse Mythen? (Berg)' })).toBe('https://de.wikipedia.org/wiki/Grosse_Mythen%3F_(Berg)');
});
