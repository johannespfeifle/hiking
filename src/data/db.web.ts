import initSqlJs, { type Database } from 'sql.js/dist/sql-wasm-browser.js';
import { getItem, setItem } from './browserStorage';
import type { Db } from './store';

/**
 * In the browser the database lives in memory and is written to IndexedDB shortly after each
 * change. Only one tab may have it open, because two would overwrite each other.
 */
let raw: Database;
let timer: ReturnType<typeof setTimeout> | undefined;
let inTransaction = false;

function write() {
  clearTimeout(timer);
  timer = undefined;
  const data = raw.export();
  // Exporting reopens the database, which resets this.
  raw.exec('PRAGMA foreign_keys = ON');
  setItem('database', data).catch((e) => {
    console.error(e);
    window.alert('Your last change could not be saved in this browser. Its storage may be full or turned off.');
  });
}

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
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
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
