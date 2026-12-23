import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Photos and files on the phone. `disk.web.ts` does the same in a browser. */
function photoFolder(): Directory {
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

export const usePhotoUri = (file: string): string | undefined => new File(photoFolder(), file).uri;

export async function keepPhoto(uri: string, id: string): Promise<string> {
  const source = new File(uri);
  const name = `${id}${source.extension || '.jpg'}`;
  await source.copy(new File(photoFolder(), name));
  return name;
}

export async function readPhoto(name: string): Promise<string | null> {
  const photo = new File(photoFolder(), name);
  return photo.exists ? photo.base64() : null;
}

export async function writePhoto(name: string, base64: string) {
  new File(photoFolder(), name).write(base64, { encoding: 'base64' });
}

export function removePhoto(name: string) {
  const file = new File(photoFolder(), name);
  if (file.exists) file.delete();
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
    text: () => file.text(),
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
      }
    },
  };
}
