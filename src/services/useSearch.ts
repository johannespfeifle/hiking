import { useEffect, useMemo, useRef, useState } from 'react';
import { findOwn, fullUrl, rank, readCoordinates, readFull, readSuggestions, suggestUrl, type Hit } from '../lib/search';
import type { Spot } from '../lib/osmSearch';
import { APP_NAME, getJson } from './request';
import { askPhone } from './search';
import { useStore } from '../data';

/** From so many letters on there is something to look for. */
export const ENOUGH = 2;
const PAUSE = 250; // ms without a new letter
const SERVICE = 'The search';
const cache = new Map<string, Hit[]>();

/** What fits the text: what the person saved, and places that come while they type. `near` is the middle of the map. */
export function useSearch(typed: string, near: Spot) {
  const text = typed.trim();
  const places = useStore((s) => s.places());
  const lists = useStore((s) => s.lists());
  const routes = useStore((s) => s.routes());
  const hikes = useStore((s) => s.hikes());
  /** `text` is what the answer is for, `full` if OpenStreetMap was asked too. */
  const [found, setFound] = useState<{ text: string; hits: Hit[]; full: boolean; problem: string }>({ text: '', hits: [], full: false, problem: '' });
  const now = useRef({ text, near });
  useEffect(() => {
    now.current = { text, near };
  });

  useEffect(() => {
    if (text.length < ENOUGH) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const url = suggestUrl(text, now.current.near);
      try {
        const hits = cache.get(url) ?? readSuggestions(await getJson(url, SERVICE, APP_NAME));
        cache.set(url, hits);
        if (!stale) setFound((f) => (f.full && f.text === text ? f : { text, hits, full: false, problem: '' }));
      } catch (e) {
        if (!stale) setFound((f) => (f.full && f.text === text ? f : { text, hits: [], full: false, problem: e instanceof Error ? e.message : String(e) }));
      }
    }, PAUSE);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [text]);

  const own = useMemo(() => (text.length < ENOUGH ? [] : findOwn(text, { places, lists, routes, hikes })), [text, places, lists, routes, hikes]);
  const all = (hits: Hit[]) => {
    if (text.length < ENOUGH) return [];
    const spot = readCoordinates(text);
    return spot ? [spot] : [...own, ...rank(hits, text, near)];
  };

  return {
    /** While the answer for a new letter is on its way, what fits from the last one stays. */
    hits: all(found.hits),
    busy: text.length >= ENOUGH && found.text !== text,
    problem: found.text === text ? found.problem : '',
    full: found.full && found.text === text,
    /** Also asks OpenStreetMap, once the person has finished typing. Resolves with everything found, or null if they typed on. */
    search: async (): Promise<Hit[] | null> => {
      const suggested = found.text === text ? found.hits : await getJson(suggestUrl(text, near), SERVICE, APP_NAME).then(readSuggestions).catch(() => []);
      let problem = '';
      let hits = await getJson(fullUrl(text, near), SERVICE, APP_NAME)
        .then(readFull)
        .catch((e) => {
          problem = e instanceof Error ? e.message : String(e);
          return [];
        });
      hits = [...suggested, ...hits];
      if (hits.length === 0) {
        const spots = await askPhone(text).catch(() => []);
        hits = spots.slice(0, 1).map((s) => ({ ...s, name: text, detail: 'Address', weight: 1 }));
      }
      if (now.current.text !== text) return null;
      setFound({ text, hits, full: true, problem: hits.length > 0 ? '' : problem });
      return all(hits);
    },
  };
}
