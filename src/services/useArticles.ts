import { useMemo } from 'react';
import { store, useStore } from '../data';
import { spread } from '../lib/tiles';
import {
  articlesUrl, byLength, LANGUAGES, parseArticles, parseSummary, SQUARES, summaryUrl, toLanguage, type Article, type Language, type Summary,
} from '../lib/wikipedia';
import { APP_NAME, getJson } from './request';
import { remember, useSquares, type Source } from './useSquares';

const LAYER = 'wikipedia';
const LANGUAGE = 'wikipediaLanguage';
const load = (url: string) => getJson(url, 'Wikipedia', APP_NAME);

export function useWikipediaSetting() {
  const on = useStore((s) => s.getSetting(LAYER)) === 'on';
  const language = toLanguage(useStore((s) => s.getSetting(LANGUAGE)), Intl.DateTimeFormat().resolvedOptions().locale);
  return { on, language };
}
export const showWikipedia = (on: boolean) => store.setSetting(LAYER, on ? 'on' : 'off');
export const setWikipediaLanguage = (language: Language) => store.setSetting(LANGUAGE, language);

const summaries = new Map<string, Summary>();

export async function loadSummary(article: Article): Promise<Summary> {
  const url = summaryUrl(article);
  return summaries.get(url) ?? remember(summaries, url, parseSummary(await load(url)));
}

const sources = Object.fromEntries((Object.keys(LANGUAGES) as Language[]).map((language): [string, Source<Article>] => [language, {
  id: `wikipedia/${language}`,
  service: 'Wikipedia',
  squares: SQUARES,
  load: async (square) => parseArticles(await load(articlesUrl(language, square)), language),
}]));

/** The articles to show on the visible part of the map. Without a language, nothing is loaded. */
export function useArticles(language: Language | null) {
  const { items, zoom, far, problem, look } = useSquares(language && sources[language]);
  const articles = useMemo(() => spread(byLength(items), zoom), [items, zoom]);
  return { articles, hint: far ? 'Zoom in to see places from Wikipedia.' : problem, look };
}
