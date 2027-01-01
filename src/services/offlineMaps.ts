import { OfflineManager } from '@maplibre/maplibre-react-native';
import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { officialAt, officialToSave } from '../lib/officialMaps';
import { photosToSave } from '../lib/photos';
import { HIKING_MAP_ZOOM, onlyIn } from '../lib/hikingMap';
import { bestZoom, boxAround } from '../lib/tiles';
import type { Pt } from '../lib/types';
import { BASEMAPS, isDrawn, ownStyle, toBasemap, type OwnStyle } from './mapStyles';

/** Loading maps at home over Wi-Fi saves the mobile radio, a large consumer in areas with poor signal. */
export const canSaveMaps = true;

const MIN_ZOOM = 8;
const MAX_ZOOM = 16;
/** Keeps downloads small for the public map services, about 100 MB at most. OpenFreeMap asks for no more than 3000 at once. */
const MAX_TILES = 3000;
const MARGIN = 1000; // m

export interface SavedMap {
  routeId: string;
  name: string;
  map: OwnStyle;
  /** From 0 to 100. */
  percent: number;
  bytes: number;
  failed: boolean;
}

interface Part extends SavedMap {
  packId: string;
}
let parts: Part[] = [];
let saved: SavedMap[] = [];
let loaded = false;
const listeners = new Set<() => void>();

function changed() {
  const byRoute = new Map<string, Part[]>();
  for (const p of parts) byRoute.set(p.routeId, [...(byRoute.get(p.routeId) ?? []), p]);
  saved = [...byRoute.values()].map((all) => ({
    ...all[0],
    percent: Math.floor(all.reduce((sum, p) => sum + p.percent, 0) / all.length),
    bytes: all.reduce((sum, p) => sum + p.bytes, 0),
    failed: all.some((p) => p.failed),
  }));
  listeners.forEach((l) => l());
}

function update(packId: string, change: Partial<Part>) {
  parts = parts.map((p) => (p.packId === packId ? { ...p, ...change } : p));
  changed();
}

const listen = [
  (pack: { id: string }, status: { percentage: number; completedResourceSize: number }) =>
    update(pack.id, { percent: status.percentage, bytes: status.completedResourceSize, failed: false }),
  (pack: { id: string }) => update(pack.id, { failed: true }),
] as const;

async function load() {
  if (loaded) return;
  loaded = true;
  for (const pack of await OfflineManager.getPacks()) {
    const { routeId, name, map: savedAs } = pack.metadata as unknown as SavedMap;
    // Where Bavaria and Baden-Württemberg have their own map now, nothing shows this one any more. The page of the route offers to save the new one.
    const [w, s, e, n] = pack.bounds;
    if ((savedAs as string) === 'germany' && officialAt([(w + e) / 2, (s + n) / 2]) !== 'germany') {
      await OfflineManager.deletePack(pack.id);
      continue;
    }
    const map = toBasemap(savedAs) as OwnStyle;
    const status = await pack.status();
    parts.push({ packId: pack.id, routeId, name, map, percent: status.percentage, bytes: status.completedResourceSize, failed: false });
    if (status.state === 'complete') continue;
    await OfflineManager.addListener(pack.id, ...listen);
    // An interrupted download does not go on by itself after a restart of the app.
    pack.resume().catch((e) => console.warn('Saved maps:', e));
  }
  changed();
}

export function useSavedMaps(): SavedMap[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      load().catch((e) => console.warn('Saved maps:', e));
      return () => void listeners.delete(l);
    },
    () => saved,
  );
}

/** Whether a map is being saved right now. One that gets no answer does not count. */
export const isSaving = () => parts.some((p) => p.percent < 100 && !p.failed);

/** Saves the map along a route, one area for each day. */
export async function saveMap(routeId: string, name: string, days: Pt[][], map: OwnStyle) {
  if (!BASEMAPS[map].offline) throw new Error('This map may not be saved.');
  await load();
  await removeMap(routeId);
  const boxes = days.map((d) => boxAround(d, MARGIN));
  const maxZoom = bestZoom(boxes, MIN_ZOOM, isDrawn(map) ? HIKING_MAP_ZOOM : MAX_ZOOM, MAX_TILES);
  const whose = (map === 'satellite' ? photosToSave(days.flat()) : map === 'official' ? officialToSave(days.flat()) : null) ?? '';
  const wanted = onlyIn(ownStyle(map, true, whose), boxes);
  // A file for each choice of sources, because a download that was interrupted reads it again.
  const style = new File(Paths.document, `style-${[map, ...whose.split(' '), ...(isDrawn(map) ? Object.keys(wanted.sources) : [])].filter(Boolean).join('-')}.json`);
  style.create({ overwrite: true });
  style.write(JSON.stringify(wanted));
  for (const bounds of boxes) {
    const pack = await OfflineManager.createPack(
      { mapStyle: style.uri, bounds, minZoom: MIN_ZOOM, maxZoom, metadata: { routeId, name, map } },
      ...listen,
    );
    parts = [...parts, { packId: pack.id, routeId, name, map, percent: 0, bytes: 0, failed: false }];
    changed();
    await pack.resume();
  }
}

export async function removeMap(routeId: string) {
  await load();
  for (const p of parts.filter((x) => x.routeId === routeId)) {
    await OfflineManager.deletePack(p.packId);
    parts = parts.filter((x) => x.packId !== p.packId);
  }
  changed();
}
