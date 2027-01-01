import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { store } from '../data';
import { backupLines, createBackupReader, createLineSplitter } from '../lib/backup';
import { batteryText } from '../lib/batteryLog';
import { dayPoints, measure } from '../lib/days';
import { fileName } from '../lib/format';
import { segments } from '../lib/geo';
import { readExport, type Export } from '../lib/googleMaps';
import { buildGpx, parseGpx } from '../lib/gpx';
import { SPORTS, toSport } from '../lib/sports';
import type { Hike, Photo, Route } from '../lib/types';
import { keepPhoto, pickFile, readPhoto, removePhoto, shareFile, writePhoto } from './disk';

export async function pickPhotos(placeId: string) {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    quality: 0.6,
  });
  for (const asset of picked.assets ?? []) {
    store.addPhoto(placeId, await keepPhoto(asset.uri, Crypto.randomUUID()));
  }
}

export function deletePhoto(photo: Photo) {
  store.deletePhoto(photo.id);
  removePhoto(photo.file);
}

export function deletePlace(id: string) {
  const photos = store.photos(id);
  store.deletePlace(id);
  photos.forEach((p) => removePhoto(p.file));
}

/** With all of its places. Returns false if it is the last list, which stays. */
export function deleteList(id: string): boolean {
  const photos = store.places().filter((p) => p.listId === id).flatMap((p) => store.photos(p.id));
  const done = store.deleteList(id);
  if (done) photos.forEach((p) => removePhoto(p.file));
  return done;
}

async function* one(text: string) {
  yield text;
}

const TEXT = { mime: 'text/plain', uti: 'public.plain-text' };
const GPX = { mime: 'application/gpx+xml', uti: 'com.topografix.gpx' };
const shareGpx = (name: string, gpx: string) => shareFile(`${fileName(name)}.gpx`, GPX, one(gpx));

export const shareRoute = (r: Route) => shareGpx(r.name, buildGpx(r.name, dayPoints(r.points, r.days)));
export const shareHike = (h: Hike) =>
  shareGpx(h.name, buildGpx(h.name, segments(store.hikePoints(h.id)), SPORTS[toSport(h.sport)].gpx, store.measured(h.id)));

export function shareBatteryLog(h: Hike) {
  // The version for testing asks the computer for its code and draws more slowly, so its numbers do not count.
  const about = `${SPORTS[toSport(h.sport)].name}, app ${Constants.expoConfig?.version}${__DEV__ ? ', only for testing (Debug)' : ''}, ${Platform.OS} ${Platform.Version}`;
  return shareFile(`battery-${fileName(h.name)}.txt`, TEXT, one(batteryText(h.name, about, store.powerLog(h.id))));
}

/** Returns the new route's id, or null if the person cancelled. */
export async function importGpx(): Promise<string | null> {
  const file = await pickFile();
  if (!file) return null;
  const { name, points } = parseGpx(await file.text());
  return store.saveRoute({
    name: name ?? (file.name.replace(/\.gpx$/i, '') || 'Imported route'),
    note: '',
    waypoints: null,
    overnight: [],
    ...measure([points]),
  });
}

/** Returns the places in an export of Google Maps, or null if the person cancelled. */
export async function pickGoogleExport(): Promise<Export | null> {
  const file = await pickFile();
  if (!file) return null;
  const chunks: Uint8Array[] = [];
  for await (const chunk of file.chunks()) chunks.push(chunk);
  const bytes = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return readExport(file.name, bytes);
}

export async function exportBackup() {
  async function* lines() {
    for await (const line of backupLines(store, readPhoto)) yield `${line}\n`;
  }
  const day = new Date().toISOString().slice(0, 10);
  await shareFile(`hiking-backup-${day}.txt`, TEXT, lines());
}

/** Returns false if the person cancelled. */
export async function importBackup(): Promise<boolean> {
  const file = await pickFile();
  if (!file) return false;

  const known = new Set(store.photos().map((p) => p.file));
  const written: string[] = [];
  let writing: Promise<void>[] = [];
  const reader = createBackupReader((name, base64) => {
    if (known.has(name)) return;
    written.push(name);
    writing.push(writePhoto(name, base64));
  });
  const splitter = createLineSplitter(reader.line);
  try {
    for await (const chunk of file.chunks()) {
      splitter.push(chunk);
      await Promise.all(writing);
      writing = [];
    }
    splitter.end();
    await Promise.all(writing);
    store.restore(reader.finish());
  } catch (e) {
    await Promise.allSettled(writing);
    written.forEach(removePhoto);
    throw e;
  }
  return true;
}
