import { beforeEach, describe, expect, it, vi } from 'vitest';

/** As much of IndexedDB as the app uses, with connections that can be cut. */
function fakeIndexedDB() {
  const items = new Map<string, unknown>();
  const connections: { cut: boolean }[] = [];
  const later = <T extends object>(target: T, event: keyof T) => void setTimeout(() => (target[event] as () => void)());
  return {
    items,
    connections,
    full: false,
    open() {
      const connection = {
        cut: false,
        close: () => void (connection.cut = true),
        transaction: () => {
          if (connection.cut) throw new DOMException('The database connection is closing.', 'InvalidStateError');
          const transaction = {
            error: null as DOMException | null,
            oncomplete() {},
            onabort() {},
            objectStore: () => ({
              get: (key: string) => ({ result: items.get(key) }),
              put: (value: unknown, key: string) => {
                if (this.full) throw new DOMException('Full', 'QuotaExceededError');
                items.set(key, value);
                return { result: undefined };
              },
            }),
          };
          later(transaction, 'oncomplete');
          return transaction;
        },
      };
      connections.push(connection);
      const request = { result: connection, onsuccess() {} };
      later(request, 'onsuccess');
      return request;
    },
  };
}

describe('browser storage', () => {
  let fake: ReturnType<typeof fakeIndexedDB>;
  let storage: typeof import('../src/data/browserStorage');

  beforeEach(async () => {
    vi.resetModules();
    fake = fakeIndexedDB();
    vi.stubGlobal('indexedDB', fake);
    storage = await import('../src/data/browserStorage');
  });

  it('keeps one connection open', async () => {
    await storage.setItem('a', 1);
    expect(await storage.getItem('a')).toBe(1);
    expect(fake.connections).toHaveLength(1);
  });

  it('connects again after the browser cut the connection', async () => {
    await storage.setItem('a', 1);
    fake.connections[0].cut = true;
    let state = 2;
    const saved = storage.setItem('a', () => state);
    state = 3;
    await Promise.all([saved, storage.getItem('b')]);
    expect(await storage.getItem('a')).toBe(3);
    expect(fake.connections).toHaveLength(2);
  });

  it('reports a full storage', async () => {
    fake.full = true;
    await expect(storage.setItem('a', 1)).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(fake.connections).toHaveLength(1);
  });
});
