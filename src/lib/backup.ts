import type { BackupRecord, Store } from '../data/store';

/**
 * Backup format: one JSON object per line, header first, parents before children.
 * Lines keep memory use low, since every photo is a line of its own.
 */
const FORMAT = 'hiking-app-backup';
const VERSION = 1;

type PhotoLine = Extract<BackupRecord, { type: 'photo' }> & { base64: string };

export async function* backupLines(
  store: Store,
  readPhoto: (file: string) => string | null | Promise<string | null>,
): AsyncGenerator<string> {
  yield JSON.stringify({ format: FORMAT, version: VERSION });
  for (const data of store.lists()) yield JSON.stringify({ type: 'list', data });
  for (const data of store.places()) yield JSON.stringify({ type: 'place', data });
  for (const data of store.photos()) {
    const base64 = await readPhoto(data.file);
    if (base64 !== null) yield JSON.stringify({ type: 'photo', data, base64 });
  }
  for (const data of store.routes()) yield JSON.stringify({ type: 'route', data });
  for (const hike of store.hikes()) {
    yield JSON.stringify({ type: 'hike', data: { hike, points: store.hikePoints(hike.id) } });
  }
  // Lets the import notice a file that was cut off.
  yield JSON.stringify({ type: 'end' });
}

export const TYPES = new Set(['list', 'place', 'photo', 'route', 'hike']);
/** Keeps files from other devices inside the photo folder. */
export const SAFE_FILE = /^[\w-]+\.\w+$/;

export function createBackupReader(writePhoto: (file: string, base64: string) => void) {
  const records: BackupRecord[] = [];
  let started = false;
  let complete = false;
  return {
    line(text: string) {
      if (!text.trim()) return;
      let value: any;
      try {
        value = JSON.parse(text);
      } catch {
        throw new Error(started ? 'The backup file is damaged.' : 'This is not a backup file of this app.');
      }
      if (!started) {
        if (value?.format !== FORMAT) throw new Error('This is not a backup file of this app.');
        if (value.version > VERSION) throw new Error('This backup needs a newer version of the app.');
        started = true;
      } else if (value.type === 'end') {
        complete = true;
      } else if (TYPES.has(value.type)) {
        if (value.type === 'photo') {
          const { data, base64 } = value as PhotoLine;
          if (!SAFE_FILE.test(data.file)) throw new Error('The backup file is damaged.');
          writePhoto(data.file, base64);
          records.push({ type: 'photo', data });
        } else records.push(value);
      }
    },
    finish(): BackupRecord[] {
      if (!complete) throw new Error('The backup file is incomplete.');
      return records;
    },
  };
}

/** Splits a byte stream into text lines without holding the whole file in memory. */
export function createLineSplitter(onLine: (line: string) => void) {
  const decoder = new TextDecoder();
  let parts: Uint8Array[] = [];
  const flush = () => {
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      all.set(p, at);
      at += p.length;
    }
    parts = [];
    onLine(decoder.decode(all));
  };
  return {
    push(chunk: Uint8Array) {
      let from = 0;
      for (let nl = chunk.indexOf(10); nl !== -1; nl = chunk.indexOf(10, from)) {
        parts.push(chunk.slice(from, nl));
        flush();
        from = nl + 1;
      }
      if (from < chunk.length) parts.push(chunk.slice(from));
    },
    end() {
      if (parts.length) flush();
    },
  };
}
