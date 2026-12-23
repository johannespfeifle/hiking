import { squareBox } from './tiles';

/** Wikipedia articles about places, from the open interface of Wikipedia. Free, without an account. */
export interface Article {
  id: number;
  language: Language;
  title: string;
  lat: number;
  lng: number;
  /** Size of the article. The more there is to say about a place, the more important it usually is. */
  length: number;
}

export interface Summary {
  text: string;
  /** A few words, such as "castle in Austria". */
  about: string;
  image: string | null;
}

/** Each language has its own articles. In the mountains, the local one knows by far the most places. */
export const LANGUAGES = { en: 'English', de: 'Deutsch', fr: 'Français', it: 'Italiano' };
export type Language = keyof typeof LANGUAGES;

/** The chosen language, else the one of the phone, else English. */
export function toLanguage(chosen: string | null, locale: string): Language {
  const known = [chosen, locale.slice(0, 2)].find((l) => l !== null && l in LANGUAGES);
  return (known as Language | undefined) ?? 'en';
}

const query = (language: Language, params: Record<string, string>) =>
  `https://${language}.wikipedia.org/w/api.php?${Object.entries({ action: 'query', format: 'json', formatversion: '2', origin: '*', ...params })
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&')}`;

/** The zoom of the squares that are loaded. Up to 20 km wide, because Wikipedia refuses larger areas. */
export const SQUARES = 11;

export function articlesUrl(language: Language, square: string): string {
  const [w, s, e, n] = squareBox(square, SQUARES).map((v) => v.toFixed(5));
  return query(language, {
    generator: 'geosearch', ggsbbox: [n, w, s, e].join('|'), ggslimit: '500', ggssort: 'relevance',
    prop: 'coordinates|info', coprop: 'type', colimit: '500',
  });
}

/** Kinds of places that are nothing to look at on a hike. Articles without a kind are kept. */
const SKIPPED = /^(adm\d|country|state|railwaystation|airport|edu|satellite|camera)/;
/** Many stations have no kind. */
const STATION = /\b(railway|metro|underground|tram|bus) (station|stop)\b|^(Haupt)?bahnhof |^Gare d|^Stazione d/i;

function pagesOf(body: any): any[] {
  if (!body || typeof body !== 'object' || body.error) throw new Error('The answer of Wikipedia could not be read.');
  // Without any result, this part of the answer is missing.
  return body.query?.pages ?? [];
}

export const parseArticles = (body: unknown, language: Language): Article[] =>
  pagesOf(body).flatMap((page) => {
    const at = page.coordinates?.[0];
    if (typeof at?.lat !== 'number' || typeof at.lon !== 'number' || SKIPPED.test(at.type ?? '') || STATION.test(page.title)) return [];
    return [{ id: page.pageid, language, title: page.title, lat: at.lat, lng: at.lon, length: page.length ?? 0 }];
  });

/** The most important ones first. */
export const byLength = (articles: Article[]) => [...articles].sort((a, b) => b.length - a.length || a.id - b.id);

/** Opens the Wikipedia app if it is installed. */
export const articleUrl = ({ language, title }: Article) =>
  `https://${language}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

export const summaryUrl = ({ language, id }: Article) =>
  query(language, {
    pageids: String(id), prop: 'extracts|pageimages|description', exintro: '1', explaintext: '1',
    piprop: 'thumbnail', pithumbsize: '330',
  });

export function parseSummary(body: unknown): Summary {
  const [page] = pagesOf(body);
  if (!page || page.missing) throw new Error('This article was not found. It may have been deleted.');
  return {
    text: (page.extract ?? '').replace(/\s+/g, ' ').trim(),
    about: page.description ?? '',
    image: page.thumbnail?.source ?? null,
  };
}
