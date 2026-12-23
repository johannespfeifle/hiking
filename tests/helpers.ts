import { DatabaseSync } from 'node:sqlite';
import { createStore, migrate, type Db } from '../src/data/store';

export function openTestDb(): Db {
  const raw = new DatabaseSync(':memory:');
  return {
    execSync: (sql) => raw.exec(sql),
    runSync: (sql, params) => raw.prepare(sql).run(...params),
    getAllSync: <T>(sql: string, params: any[]) => raw.prepare(sql).all(...params) as T[],
    getFirstSync: <T>(sql: string, params: any[]) => (raw.prepare(sql).get(...params) as T) ?? null,
    withTransactionSync(task) {
      raw.exec('BEGIN');
      try {
        task();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

export function testStore(name = '') {
  const db = openTestDb();
  migrate(db);
  migrate(db); // Running it again must be harmless.
  let n = 0;
  return createStore(db, () => `${name}id${++n}`);
}
