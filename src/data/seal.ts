import type { Db } from './store';

export type OpenDb = Db & { closeSync(): void };

/** What this needs of the phone, so that it can be tried on a computer with real files. */
export interface Phone {
  open(name: string): OpenDb;
  /** Where the file is, for SQLite itself. */
  path(name: string): string;
  /** An unencrypted database begins with words that say so. An empty file counts as none. */
  kind(name: string): 'none' | 'plain' | 'sealed';
  move(from: string, to: string): void;
  remove(name: string): void;
  /** Null if the phone has none. Throws if it cannot tell right now. */
  getKey(): string | null;
  /** Makes one and keeps it: 64 letters and digits, for 256 bits. */
  newKey(): string;
}

export interface Opened {
  db: OpenDb;
  /** Null while the data is not encrypted. */
  key: string | null;
  /** Why it is not. */
  problem: string | null;
  /** There was data that the key of this phone does not open, for example from the backup of another phone. It was put aside. */
  strange: boolean;
}

const FILE = 'hiking.db';
/** The unencrypted file, from the moment its encrypted copy has been checked until that one has been opened in its place. */
const OLD = 'hiking-plain.db';
const COPY = 'hiking-copy.db';
/** SQLite keeps the newest changes next to the file. */
const PARTS = ['', '-wal', '-shm', '-journal'];

const literal = (key: string) => `"x'${key}'"`;
const quoted = (text: string) => `'${text.replace(/'/g, "''")}'`;
const value = (db: Db, sql: string) => Object.values(db.getFirstSync<Record<string, string | number>>(sql, []) ?? {})[0];

/**
 * Opens the database, encrypted with a key that the phone keeps. One without encryption, from before 2027, is encrypted first. Whatever goes
 * wrong or wherever the app ends meanwhile, one complete file stays, and the next start goes on from there.
 */
export function openSealed(phone: Phone): Opened {
  const test = phone.open(':memory:');
  const canSeal = value(test, 'PRAGMA cipher_version') !== undefined;
  test.closeSync();

  if (phone.kind(FILE) === 'none' && phone.kind(OLD) !== 'none') phone.move(OLD, FILE);
  const kind = phone.kind(FILE);
  if (!canSeal) {
    if (kind === 'sealed') throw new Error('The data is encrypted, and this build of the app cannot read that. Make the native folders anew with "npx expo prebuild" and build again.');
    return { db: phone.open(FILE), key: null, problem: 'this build of the app cannot do it', strange: false };
  }

  const goOnPlain = (e: unknown, strange = false): Opened => {
    console.warn('Could not encrypt the data:', e);
    return { db: phone.open(FILE), key: null, problem: `it failed: ${(e as Error).message}`, strange };
  };
  let key: string | null;
  try {
    key = phone.getKey();
  } catch (e) {
    if (kind === 'sealed') throw e;
    return goOnPlain(e);
  }
  if (kind === 'plain') {
    try {
      key ??= phone.newKey();
      seal(phone, key);
    } catch (e) {
      if (phone.kind(FILE) === 'none') phone.move(OLD, FILE);
      return goOnPlain(e);
    }
  }

  let db = key === null ? null : unlock(phone, FILE, key);
  const strange = db === null && phone.kind(FILE) === 'sealed';
  if (strange) {
    putAside(phone);
    // The app ended right after encrypting, and then the key was lost.
    if (phone.kind(OLD) !== 'none') {
      phone.move(OLD, FILE);
      return { db: phone.open(FILE), key: null, problem: 'the encrypted copy could not be opened', strange: false };
    }
  }
  try {
    key ??= phone.newKey();
  } catch (e) {
    return goOnPlain(e, strange); // There is no file yet, or no longer.
  }
  db ??= unlock(phone, FILE, key);
  if (!db) throw new Error('The new database cannot be read.');
  try {
    phone.remove(OLD);
  } catch (e) {
    console.warn('The unencrypted data is still there, until the next start:', e);
  }
  return { db, key, problem: null, strange };
}

/** Null if the key does not fit. */
function unlock(phone: Phone, name: string, key: string): OpenDb | null {
  const db = phone.open(name);
  try {
    db.execSync(`PRAGMA key = ${literal(key)}`);
    value(db, 'SELECT count(*) FROM sqlite_master'); // Only reading shows whether the key fits.
    return db;
  } catch (e) {
    db.closeSync();
    if (/not a database/i.test(String(e))) return null;
    throw e;
  }
}

/** Nothing is deleted, in case the key turns up. */
function putAside(phone: Phone) {
  let n = 1;
  while (phone.kind(`hiking-locked-${n}.db`) !== 'none') n++;
  for (const part of PARTS) if (phone.kind(FILE + part) !== 'none') phone.move(FILE + part, `hiking-locked-${n}.db${part}`);
}

function seal(phone: Phone, key: string) {
  for (const part of PARTS) phone.remove(COPY + part); // Of a try that was cut off.
  const plain = phone.open(FILE);
  let version;
  try {
    version = value(plain, 'PRAGMA user_version');
    // Moves the newest changes into the file, so that the file alone is all of it.
    if (value(plain, 'PRAGMA journal_mode = DELETE') !== 'delete') throw new Error('The database is in use.');
    plain.execSync(`ATTACH DATABASE ${quoted(phone.path(COPY))} AS sealed KEY ${literal(key)}`);
    value(plain, "SELECT sqlcipher_export('sealed')");
    plain.execSync(`PRAGMA sealed.user_version = ${version}`);
    plain.execSync('DETACH DATABASE sealed');
  } finally {
    plain.closeSync();
  }
  if (phone.kind(COPY) !== 'sealed') throw new Error('The copy is not encrypted.');

  const copy = unlock(phone, COPY, key);
  if (!copy) throw new Error('The copy cannot be opened.');
  try {
    compare(copy, phone.path(FILE));
  } finally {
    copy.closeSync();
  }
  phone.move(FILE, OLD);
  phone.move(COPY, FILE);
}

/** Throws unless every table of this database is the same as in the unencrypted file. */
function compare(copy: Db, plainPath: string) {
  if (value(copy, 'PRAGMA integrity_check') !== 'ok') throw new Error('The copy is damaged.');
  copy.execSync(`ATTACH DATABASE ${quoted(plainPath)} AS plain KEY ''`);
  if (value(copy, 'PRAGMA main.user_version') !== value(copy, 'PRAGMA plain.user_version')) throw new Error('The copy has another version.');
  const same = (what: string, table: string) => {
    const rows = (of: string) => `SELECT ${what} FROM ${of}.${table}`;
    return value(copy, `SELECT (SELECT count(*) FROM main.${table}) = (SELECT count(*) FROM plain.${table}) AND NOT EXISTS (${rows('plain')} EXCEPT ${rows('main')})`) === 1;
  };
  if (!same('type, name, tbl_name, sql', 'sqlite_master')) throw new Error('The copy has other tables.');
  for (const { name } of copy.getAllSync<{ name: string }>("SELECT name FROM plain.sqlite_master WHERE type = 'table'", []))
    if (!same('*', `"${name}"`)) throw new Error(`The copy of ${name} is not complete.`);
  copy.execSync('DETACH DATABASE plain');
}
