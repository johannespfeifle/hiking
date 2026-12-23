import { useCallback, useEffect, useMemo, useState } from 'react';
import { store, useStore } from '../data';
import {
  ALL_SQUARES, byImportance, departuresUrl, MAIN_SQUARES, parseDepartures, parseMapStops, parseTrack, stopsUrl, tripFor, tripUrl,
  withoutCopies, type MapStop, type StopLine, type Track,
} from '../lib/stops';
import { spread, type Box } from '../lib/tiles';
import { APP_NAME, getJson } from './request';
import { remember, useSquares, type Source } from './useSquares';

const LAYER = 'transitStops';
const SERVICE = 'The timetable';
const load = (url: string) => getJson(url, SERVICE, APP_NAME);

export const useStopsSetting = () => useStore((s) => s.getSetting(LAYER)) === 'on';
export const showStops = (on: boolean) => store.setSetting(LAYER, on ? 'on' : 'off');

const source = (squares: number, from?: number): Source<MapStop> => ({
  id: `stops/${squares}`, service: SERVICE, squares, from,
  load: async (square) => parseMapStops(await load(stopsUrl(square, squares))),
});
/** Trains, cable cars and boats show early. Trams and buses would cover the map, so they need a closer look. */
const main = source(MAIN_SQUARES);
const all = source(ALL_SQUARES, 13.5);

/** The stops to show on the visible part of the map. While off, nothing is loaded. */
export function useStops(on: boolean) {
  const { items: early, zoom, far, problem, look: lookEarly } = useSquares(on ? main : null);
  const { items: close, problem: other, look: lookClose } = useSquares(on ? all : null);
  const stops = useMemo(() => withoutCopies(spread(byImportance([...early, ...close]), zoom)), [early, close, zoom]);
  const look = useCallback((box: Box, at: number) => {
    lookEarly(box, at);
    lookClose(box, at);
  }, [lookEarly, lookClose]);
  return { stops, hint: far ? 'Zoom in to see stops.' : (problem ?? other), look };
}

const FRESH = 60000; // ms
const REFRESH = 120000;
const MAX_TRIPS = 10;
const departures = new Map<string, { lines: StopLine[]; at: number }>();
const tracks = new Map<string, Track[]>();
const NO_TRACKS: Track[] = [];

/** The next departures at a stop and where its lines go. Without a stop, or while nobody looks, nothing is loaded. */
export function useDepartures(stop: MapStop | null, visible: boolean) {
  const [result, setResult] = useState<{ stop: MapStop; lines?: StopLine[]; problem?: string } | null>(null);
  const [ways, setWays] = useState<{ stop: MapStop; tracks: Map<string, Track[]> } | null>(null);

  useEffect(() => {
    if (!stop || !visible) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const known = departures.get(stop.id);
        const { lines } = known && Date.now() - known.at < FRESH
          ? known
          : remember(departures, stop.id, { lines: parseDepartures(await load(departuresUrl(stop)), stop), at: Date.now() });
        if (!cancelled) setResult({ stop, lines });
      } catch (e) {
        const problem = e instanceof Error ? e.message : String(e);
        // Older times are still useful.
        if (!cancelled) setResult((r) => (r?.stop === stop && r.lines ? r : { stop, problem }));
      }
    };
    void refresh();
    const timer = setInterval(refresh, REFRESH);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [stop, visible]);

  const { lines, problem } = result?.stop === stop ? result : {};
  useEffect(() => {
    if (!stop || !lines) return;
    let cancelled = false;
    (async () => {
      const id = (line: StopLine) => `${stop.id}/${line.key}`;
      for (let trips = 0; !cancelled; trips++) {
        const loaded = lines.map((line) => tracks.get(id(line)) as Track[]);
        setWays({ stop, tracks: new Map(lines.map((line, i) => [line.key, loaded[i] ?? NO_TRACKS])) });
        const line = tripFor(lines, loaded);
        if (!line || trips === MAX_TRIPS) return;
        remember(tracks, id(line), parseTrack(await load(tripUrl(line.departures[0].trip))));
      }
    })().catch((e) => console.warn('No lines:', e));
    return () => {
      cancelled = true;
    };
  }, [stop, lines]);

  return { lines, problem, tracks: ways?.stop === stop ? ways.tracks : null };
}
