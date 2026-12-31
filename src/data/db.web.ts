import initSqlJs, { type Database } from 'sql.js/dist/sql-wasm-browser.js';
import { canSeal, replaceBySealed, seal, unseal, type Sealed } from './browserSeal';
import { getItem, setItem } from './browserStorage';
import type { Db } from './store';

/**
 * In the browser the database lives in memory and is written to IndexedDB, encrypted, shortly after each
 * change. Only one tab may have it open, because two would overwrite each other.
 */
const SEALED = 'database/sealed';
/** Where it was until the end of 2026, not encrypted. */
const PLAIN = 'database';
export let sealProblem: string | null = null;
/** Only the phone can get data without the key for it. */
export const isStrange = false;
const TRIES = 3;
let raw: Database;
let timer: ReturnType<typeof setTimeout> | undefined;
let inTransaction = false;
let isWriting = false;
let writeAgain = false;
/** How often saving has failed since it last worked. */
let failures = 0;

async function save() {
  const data = raw.export() as Uint8Array<ArrayBuffer>;
  // Exporting reopens the database, which resets this.
  raw.exec('PRAGMA foreign_keys = ON');
  if (sealProblem === null) await setItem(SEALED, await seal(data));
  else await setItem(PLAIN, data);
}

async function load(): Promise<Uint8Array | undefined> {
  const sealed = await getItem<Sealed>(SEALED);
  if (sealed) return unseal(sealed);
  const plain = await getItem<Uint8Array<ArrayBuffer>>(PLAIN);
  if (!canSeal) sealProblem = 'this browser only does it on websites with https';
  else if (plain) {
    await replaceBySealed(PLAIN, SEALED, plain).catch((e) => {
      console.warn('Could not encrypt the data:', e);
      sealProblem = `it failed: ${e?.message}`;
    });
  }
  return plain;
}

function write() {
  clearTimeout(timer);
  writeAgain = false;
  timer = undefined;
  // One after the other, so that an older state never replaces a newer one.
  if (isWriting) {
    writeAgain = true;
    return;
  }
  isWriting = true;
  save()
    .then(
      () => (failures = 0),
      (e) => {
        console.error(e);
        failures++;
        // In the background, saving may not be possible. It is tried again when the page is visible.
        if (document.visibilityState === 'hidden') return;
        if (failures < TRIES) timer ??= setTimeout(write, 1000);
        // Says it once, not after every change.
        else if (failures === TRIES) window.alert(problem(e));
      },
    )
    .finally(() => {
      isWriting = false;
      if (writeAgain) write();
    });
}

const problem = (e: Error | null) =>
  e?.name === 'QuotaExceededError'
    ? 'Your changes cannot be saved, because the storage of this browser is full. Keep this page open and free some space. The app tries again with your next change.'
    : `Your changes cannot be saved in this browser right now. Keep this page open. The app tries again with your next change and when you come back to this page.\n\n${e?.name ?? 'Unknown error'}: ${e?.message ?? ''}`;

const changed = () => {
  if (!inTransaction) timer ??= setTimeout(write, 200);
};

export async function openDatabase(): Promise<boolean> {
  const alone = await new Promise<boolean>((resolve) => {
    if (!navigator.locks) return resolve(true);
    // Held until the tab closes.
    void navigator.locks.request('hiking-database', { ifAvailable: true }, (lock) => {
      resolve(lock !== null);
      return lock ? new Promise(() => {}) : undefined;
    });
  });
  if (!alone) return false;
  const [SQL, saved] = await Promise.all([
    initSqlJs({ locateFile: () => `${process.env.EXPO_BASE_URL ?? ''}/vendor/sql-wasm-browser.wasm` }),
    load(),
  ]);
  raw = new SQL.Database(saved);
  // Asks the browser not to clear the data when space runs low.
  void navigator.storage?.persist?.();
  const flush = () => timer !== undefined && write();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
    else if (failures > 0) write();
  });
  window.addEventListener('pagehide', flush);
  return true;
}

function all<T>(sql: string, params: (string | number | null)[]): T[] {
  const statement = raw.prepare(sql);
  try {
    statement.bind(params);
    const rows: T[] = [];
    while (statement.step()) rows.push(statement.getAsObject() as T);
    return rows;
  } finally {
    statement.free();
  }
}

export const db: Db = {
  execSync(sql) {
    raw.exec(sql);
    changed();
  },
  runSync(sql, params) {
    raw.run(sql, params);
    changed();
  },
  getAllSync: all,
  getFirstSync: <T>(sql: string, params: (string | number | null)[]) => all<T>(sql, params)[0] ?? null,
  withTransactionSync(task) {
    raw.exec('BEGIN');
    inTransaction = true;
    try {
      task();
      raw.exec('COMMIT');
    } catch (e) {
      raw.exec('ROLLBACK');
      throw e;
    } finally {
      inTransaction = false;
    }
    changed();
  },
};
