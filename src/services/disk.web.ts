import { useEffect, useState } from 'react';
import { canSeal, replaceBySealed, seal, unseal, type Sealed } from '../data/browserSeal';
import { getItem, removeItem, setItem } from '../data/browserStorage';
import type { PickedFile } from './disk';

const plainKey = (name: string) => `photo/${name}`;
const key = (name: string) => `photo/${name}/sealed`;

async function load(name: string): Promise<Blob | null> {
  const sealed = await getItem<Sealed>(key(name));
  if (sealed) return new Blob([await unseal(sealed)], { type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' });
  return (await getItem<Blob>(plainKey(name))) ?? null;
}

const save = async (name: string, photo: Blob) =>
  canSeal ? setItem(key(name), await seal(new Uint8Array(await photo.arrayBuffer()))) : setItem(plainKey(name), photo);

/** At the start: encrypts the photos from before 2027. */
export async function sealPhotos(names: string[]) {
  if (!canSeal) return;
  for (const name of names) {
    const photo = await getItem<Blob>(plainKey(name));
    if (photo) await replaceBySealed(plainKey(name), key(name), new Uint8Array(await photo.arrayBuffer()));
  }
}

export function usePhotoUri(file: string): string | undefined {
  const [uri, setUri] = useState<string>();
  useEffect(() => {
    let url: string | undefined;
    let gone = false;
    void load(file).then((photo) => {
      if (!photo || gone) return;
      url = URL.createObjectURL(photo);
      setUri(url);
    });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  return uri;
}

export async function keepPhoto(uri: string, id: string): Promise<string> {
  const photo = await (await fetch(uri)).blob();
  const name = `${id}.${photo.type === 'image/png' ? 'png' : 'jpg'}`;
  await save(name, photo);
  return name;
}

export async function readPhoto(name: string): Promise<string | null> {
  const photo = await load(name);
  if (!photo) return null;
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(photo);
  });
  return url.slice(url.indexOf(',') + 1);
}

export async function writePhoto(name: string, base64: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  await save(name, new Blob([bytes], { type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' }));
}

export function removePhoto(name: string) {
  Promise.all([removeItem(key(name)), removeItem(plainKey(name))]).catch((e) => console.warn('Could not delete a photo:', e));
}

export async function shareFile(name: string, type: { mime: string }, parts: AsyncIterable<string>) {
  const all: string[] = [];
  for await (const part of parts) all.push(part);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(all, { type: type.mime }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export function pickFile(): Promise<PickedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.oncancel = () => resolve(null);
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      resolve({
        name: file.name,
        text: () => file.text(),
        async *chunks() {
          for (let at = 0; at < file.size; at += 1 << 20) {
            yield new Uint8Array(await file.slice(at, at + (1 << 20)).arrayBuffer());
          }
        },
      });
    };
    input.click();
  });
}
