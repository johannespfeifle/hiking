import * as Crypto from 'expo-crypto';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { defaultDatabaseDirectory, openDatabaseSync } from 'expo-sqlite';
import { openSealed, type Phone } from './seal';

const folder = new Directory(Paths.document, 'SQLite');
const KEY = 'databaseKey';

const phone: Phone = {
  open: (name) => openDatabaseSync(name),
  path: (name) => `${defaultDatabaseDirectory}/${name}`,
  kind(name) {
    const file = new File(folder, name);
    if (!file.exists) return 'none';
    const handle = file.open(FileMode.ReadOnly);
    try {
      const start = String.fromCharCode(...handle.readBytesSync(15));
      return start === '' ? 'none' : start === 'SQLite format 3' ? 'plain' : 'sealed';
    } finally {
      handle.close();
    }
  },
  move: (from, to) => new File(folder, from).moveSync(new File(folder, to)),
  remove(name) {
    const file = new File(folder, name);
    if (file.exists) file.delete();
  },
  getKey: () => SecureStore.getItem(KEY),
  newKey() {
    // Only the test on a Mac sets one, to look into the database afterwards.
    const key = process.env.EXPO_PUBLIC_TEST_KEY || Array.from(Crypto.getRandomBytes(32), (byte) => byte.toString(16).padStart(2, '0')).join('');
    // Recordings go on while the phone is locked. A new phone gets the key when the old one is copied to it directly.
    SecureStore.setItem(KEY, key, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    if (SecureStore.getItem(KEY) !== key) throw new Error('The phone did not keep the key.');
    return key;
  },
};

const opened = openSealed(phone);
export const db = opened.db;
/** What the data is encrypted with, or null while it is not. */
export const dataKey = opened.key;
/** Why it is not encrypted. */
export const sealProblem = opened.problem;
/** There was data of another phone, which cannot be opened here. */
export const isStrange = opened.strange;
