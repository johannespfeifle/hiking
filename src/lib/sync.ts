import type { BackupRecord, Store, SyncState } from '../data/store';
import { SAFE_FILE, TYPES } from './backup';

const VERSION = 1;

export interface Pipe {
  send: (text: string) => Promise<void>;
  /** Called once. Messages arrive in order. */
  receive: (onText: (text: string) => void, onClose: (reason: Error) => void) => void;
}

export interface PhotoFiles {
  read: (file: string) => Promise<string | null>;
  write: (file: string, base64: string) => Promise<void>;
  remove: (file: string) => void;
}

type Message =
  | { type: 'hello'; version: number; state: SyncState }
  | { type: 'record'; record: BackupRecord; base64?: string }
  | { type: 'end' }
  | { type: 'done' };

/** Both devices run this at the same time. Nothing is changed until everything has arrived. */
export function runSync(
  store: Store,
  pipe: Pipe,
  photos: PhotoFiles,
  onProgress: (sent: number, received: number) => void = () => {},
): Promise<{ sent: number; received: number }> {
  const records: BackupRecord[] = [];
  const written: string[] = [];
  let deletions: SyncState['deletions'] = [];
  let sent = 0;
  let merged = false;
  let ended = false;
  const send = (m: Message) => pipe.send(JSON.stringify(m));

  return new Promise((resolve, reject) => {
    const fail = (e: unknown) => {
      if (ended) return;
      ended = true;
      if (!merged) written.forEach(photos.remove);
      reject(e instanceof Error ? e : new Error(String(e)));
    };

    const sendAll = async (other: SyncState) => {
      for (const read of store.newerThan(other)) {
        if (ended) return;
        const record = read();
        if (!record) continue;
        const base64 = record.type === 'photo' ? await photos.read(record.data.file) : null;
        if (record.type === 'photo' && base64 === null) continue;
        await send({ type: 'record', record, ...(base64 === null ? {} : { base64 }) });
        onProgress(++sent, records.length);
      }
      await send({ type: 'end' });
    };

    const handle = async (m: Message) => {
      if (ended) return;
      if (m.type === 'hello') {
        if (m.version !== VERSION) throw new Error('The app versions differ. Update the app on both devices.');
        deletions = m.state.deletions;
        sendAll(m.state).catch(fail);
      } else if (m.type === 'record') {
        if (!TYPES.has(m.record.type)) return;
        if (m.record.type === 'photo') {
          const { file } = m.record.data;
          if (!SAFE_FILE.test(file) || typeof m.base64 !== 'string') throw new Error('A photo arrived damaged.');
          await photos.write(file, m.base64);
          written.push(file);
        }
        records.push(m.record);
        onProgress(sent, records.length);
      } else if (m.type === 'end') {
        const unused = store.merge(records, deletions);
        merged = true;
        unused.forEach(photos.remove);
        await send({ type: 'done' });
      } else if (m.type === 'done') {
        // The other device sends this only after it has stored everything from here.
        remoteDone = true;
      }
      if (merged && remoteDone) {
        ended = true;
        resolve({ sent, received: records.length });
      }
    };
    let remoteDone = false;

    let queue = Promise.resolve();
    pipe.receive((text) => {
      queue = queue.then(() => handle(JSON.parse(text))).catch(fail);
    }, fail);
    send({ type: 'hello', version: VERSION, state: store.syncState() }).catch(fail);
  });
}
