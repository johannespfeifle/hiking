import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { squaresIn, type Box } from '../lib/tiles';
import { BusyError } from './request';

/** Points for the map that come from a free service, in fixed squares, so that going back on the map loads nothing again. */
export interface Source<T> {
  id: string;
  /** Sources of the same service wait together when it is busy. */
  service: string;
  /** The zoom of the squares. */
  squares: number;
  /** The zoom of the map from which on they are needed. */
  from?: number;
  load: (square: string) => Promise<T[]>;
}

const MAX_SQUARES = 15;
const RETRY = 30000; // ms
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function remember<T>(cache: Map<string, T>, key: string, value: T) {
  if (cache.size >= 150) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
  return value;
}

const cache = new Map<string, unknown[]>();
/** When each service may be called again. */
const busyUntil = new Map<string, number>();
const TRIES = 4;

/** Milliseconds until asking again makes sense, or null if it does not. */
function waitAfter(e: unknown, failures: number): number | null {
  if (e instanceof BusyError) return Math.min(Math.max(e.wait, 5000), 120000);
  // A browser may not read the answer of a busy service, so it looks like no connection at all.
  return Platform.OS === 'web' && navigator.onLine && failures < TRIES ? 10000 : null;
}

/** What a source has for the visible part of the map. Without a source, nothing is loaded. */
export function useSquares<T>(source: Source<T> | null) {
  // Both only change now and then, so that moving the map a little does not draw anything again.
  const [view, setView] = useState('');
  const [zoom, setZoom] = useState(0);
  const [loaded, setLoaded] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const failedAt = useRef<number | null>(null);
  const area = useRef<{ box: Box; at: number } | null>(null);

  /** To be called whenever the map has moved. */
  const look = useCallback((box: Box, at: number) => {
    area.current = { box, at };
    setView((source && at >= (source.from ?? 0) && squaresIn(box, source.squares, MAX_SQUARES)?.join(' ')) || '');
    setZoom(Math.floor(at * 2) / 2);
    if (failedAt.current !== null && Date.now() - failedAt.current > RETRY) {
      failedAt.current = null;
      setAttempt((n) => n + 1);
    }
  }, [source]);

  // The layer was just turned on, or shows something else now.
  useEffect(() => {
    if (area.current) look(area.current.box, area.current.at);
  }, [look]);

  useEffect(() => {
    if (!source || !view) return;
    const { id, service, load } = source;
    let cancelled = false;
    // Wait until the map rests, then ask for one square at a time to go easy on the free server.
    const timer = setTimeout(async () => {
      let failures = 0;
      try {
        const missing = view.split(' ').filter((square) => !cache.has(`${id}/${square}`));
        while (missing.length > 0) {
          const [square] = missing;
          try {
            await pause(Math.max(0, (busyUntil.get(service) ?? 0) - Date.now()));
            if (cancelled) return;
            remember(cache, `${id}/${square}`, await load(square));
            missing.shift();
            failures = 0;
          } catch (e) {
            const wait = waitAfter(e, ++failures);
            if (wait === null) throw e;
            busyUntil.set(service, Date.now() + wait);
            if (!cancelled) setProblem(`${service} ${e instanceof BusyError ? 'is busy' : 'does not answer'}. The app tries again in a moment.`);
            continue;
          }
          if (cancelled) return;
          setProblem(null);
          setLoaded((n) => n + 1);
        }
        failedAt.current = null;
        setProblem(null);
      } catch (e) {
        if (cancelled) return;
        failedAt.current = Date.now();
        setProblem(e instanceof Error ? e.message : String(e));
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [source, view, attempt]);

  const items = useMemo(
    () => (source && view ? view.split(' ').flatMap((square) => (cache.get(`${source.id}/${square}`) ?? []) as T[]) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, view, loaded],
  );
  /** `far` means that the map shows too much for it. */
  return { items, zoom, far: !!source && !view, problem: source && view ? problem : null, look };
}
