import { Directory, File, Paths } from 'expo-file-system';

// Squares of the trails that were loaded once stay on the phone, so planning there needs no connection. iOS may remove them when it is full.
const folder = new Directory(Paths.cache, 'trails');
const fileOf = (name: string) => new File(folder, name);
/** Trails change slowly. After this time, a square is still used, but loaded again for the next time. */
const OLD = 60 * 24 * 3600 * 1000;

export async function keptSquare(name: string): Promise<{ data: Uint8Array; old: boolean } | null> {
  const file = fileOf(name);
  if (!file.exists) return null;
  return { data: await file.bytes(), old: Date.now() - (file.lastModified ?? 0) > OLD };
}

export async function keepSquare(name: string, data: Uint8Array) {
  if (!folder.exists) folder.create({ intermediates: true });
  await fileOf(name).write(data);
}

export function dropSquare(name: string) {
  const file = fileOf(name);
  if (file.exists) file.delete();
}
