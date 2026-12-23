import initSqlJs, { type Database } from 'sql.js/dist/sql-wasm-browser.js';
import { getItem, setItem } from './browserStorage';
import type { Db } from './store';

/**
 * In the browser the database lives in memory and is written to IndexedDB shortly after each
 * change. Only one tab may have it open, because two would overwrite each other.
 */
const TRIES = 3;
let raw: Database;
let timer: ReturnType<typeof setTimeout> | undefined;
let inTransaction = false;
/** How often saving has failed since it last worked. */
let failures = 0;

function write() {
  clearTimeout(timer);
  timer = undefined;
  setItem('database', () => {
    const data = raw.export();
    // Exporting reopens the database, which resets this.
    raw.exec('PRAGMA foreign_keys = ON');
    return data;
  }).then(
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
  );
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
    getItem<Uint8Array>('database'),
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
