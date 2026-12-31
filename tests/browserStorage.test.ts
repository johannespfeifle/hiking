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
              delete: (key: string) => ({ result: void items.delete(key) }),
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
    await Promise.all([storage.setItem('a', 2), storage.getItem('b')]);
    expect(await storage.getItem('a')).toBe(2);
    expect(fake.connections).toHaveLength(2);
  });

  it('encrypts, with a key that nobody can read', async () => {
    const { replaceBySealed, unseal } = await import('../src/data/browserSeal');
    const bytes = new TextEncoder().encode('Bachalpsee');
    fake.items.set('plain', bytes);
    await replaceBySealed('plain', 'sealed', bytes);
    expect([...fake.items.keys()].sort()).toEqual(['key', 'sealed']);
    const sealed = fake.items.get('sealed') as import('../src/data/browserSeal').Sealed;
    expect(Buffer.from(sealed.data).toString('latin1')).not.toContain('Bachalpsee');
    expect(new TextDecoder().decode(await unseal(sealed))).toBe('Bachalpsee');
    const key = fake.items.get('key') as CryptoKey;
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
    // The same key the next time, and never the same numbers twice.
    vi.resetModules();
    const later = await import('../src/data/browserSeal');
    expect(new TextDecoder().decode(await later.unseal(sealed))).toBe('Bachalpsee');
    expect((await later.seal(bytes)).iv).not.toEqual((await later.seal(bytes)).iv);
    // Without the key there is no data.
    fake.items.delete('key');
    vi.resetModules();
    await expect((await import('../src/data/browserSeal')).unseal(sealed)).rejects.toThrow();
  });

  it('reports a full storage', async () => {
    fake.full = true;
    await expect(storage.setItem('a', 1)).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(fake.connections).toHaveLength(1);
  });
});
