import { AESEncryptionKey, aesDecryptAsync, aesEncryptAsync, AESSealedData, CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { dataKey } from '../data/db';

/** Photos and files on the phone. `disk.web.ts` does the same in a browser. */
function photoFolder(): Directory {
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

const plainFile = (name: string) => new File(photoFolder(), name);
const sealedFile = (name: string) => new File(photoFolder(), `${name}.sealed`);

let photoKey: Promise<AESEncryptionKey> | undefined;
/** Photos have a key of their own, which comes from the one of the database. */
const getPhotoKey = (key: string) =>
  (photoKey ??= digestStringAsync(CryptoDigestAlgorithm.SHA256, `photos ${key}`).then((hex) => AESEncryptionKey.import(hex, 'hex')));

const open = async (name: string, key: string) =>
  aesDecryptAsync(AESSealedData.fromCombined(await sealedFile(name).bytes()), await getPhotoKey(key), { output: 'base64' });

export async function readPhoto(name: string): Promise<string | null> {
  if (plainFile(name).exists) return plainFile(name).base64();
  return dataKey && sealedFile(name).exists ? open(name, dataKey) : null;
}

export async function writePhoto(name: string, base64: string) {
  if (!dataKey) return plainFile(name).write(base64, { encoding: 'base64' });
  const sealed = await aesEncryptAsync(base64, await getPhotoKey(dataKey));
  sealedFile(name).write(await sealed.combined());
}

/** At the start: encrypts the photos from before 2027, and tidies up. */
export async function sealPhotos(names: string[]) {
  dropAllCopies();
  if (!dataKey) return;
  for (const name of names) {
    const photo = plainFile(name);
    if (!photo.exists) continue;
    const base64 = await photo.base64();
    await writePhoto(name, base64);
    if ((await open(name, dataKey)) !== base64) throw new Error(`The encrypted photo ${name} is not the same.`);
    photo.delete();
  }
}

export function usePhotoUri(file: string): string | undefined {
  const [uri, setUri] = useState<string>();
  useEffect(() => {
    let gone = false;
    readPhoto(file)
      .then((base64) => !gone && base64 && setUri(`data:image/${file.endsWith('.png') ? 'png' : 'jpeg'};base64,${base64}`))
      .catch((e) => console.warn('Could not read a photo:', e));
    return () => {
      gone = true;
    };
  }, [file]);
  return uri;
}

export async function keepPhoto(uri: string, id: string): Promise<string> {
  const source = new File(uri);
  const name = `${id}${source.extension || '.jpg'}`;
  await writePhoto(name, await source.base64());
  dropCopy(source);
  return name;
}

export function removePhoto(name: string) {
  for (const file of [plainFile(name), sealedFile(name)]) if (file.exists) file.delete();
}

const pathOf = (item: File | Directory) => item.uri.replace('file:///private/', 'file:///');

/** Deletes a copy that is not encrypted. Only inside the folders for temporary files of this app, never what the person chose somewhere else. */
function dropCopy(item: File | Directory) {
  const documents = Paths.document;
  if (!pathOf(item).startsWith(pathOf(documents.parentDirectory)) || pathOf(item).startsWith(pathOf(documents))) return;
  try {
    if (item.exists) item.delete();
  } catch (e) {
    console.warn('Could not delete a copy:', e);
  }
}

/** What was left over when the app ended too early: exported files, and copies of chosen ones. */
function dropAllCopies() {
  const temporary = new Directory(Paths.document.parentDirectory, 'tmp');
  for (const item of Paths.cache.list()) if (/\.(gpx|txt)$|^(ImagePicker|expo-sharing-tmp)$/.test(item.name)) dropCopy(item);
  if (temporary.exists) for (const item of temporary.list()) if (item.name.endsWith('-Inbox')) dropCopy(item);
}

/** Writes a file piece by piece and opens the share sheet for it. */
export async function shareFile(name: string, type: { mime: string; uti: string }, parts: AsyncIterable<string>) {
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  const handle = file.open();
  const encoder = new TextEncoder();
  try {
    for await (const part of parts) await handle.writeBytes(encoder.encode(part));
  } finally {
    handle.close();
  }
  await Sharing.shareAsync(file.uri, { mimeType: type.mime, UTI: type.uti });
  // The app that got it may still be reading it.
  setTimeout(() => dropCopy(file), 10 * 60_000);
}

export interface PickedFile {
  name: string;
  text: () => Promise<string>;
  chunks: () => AsyncIterable<Uint8Array>;
}

export async function pickFile(): Promise<PickedFile | null> {
  const picked = await File.pickFileAsync();
  if (picked.canceled) return null;
  const file = picked.result;
  return {
    name: file.name,
    text: () => file.text().finally(() => dropCopy(file)),
    async *chunks() {
      const handle = file.open();
      try {
        for (;;) {
          const chunk = await handle.readBytes(1 << 20);
          if (chunk.length === 0) return;
          yield chunk;
        }
      } finally {
        handle.close();
        dropCopy(file);
      }
    },
  };
}
