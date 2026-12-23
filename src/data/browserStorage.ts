/** A small key-value store in IndexedDB. Only used by the web version. */
let opened: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  return (opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('hiking-app', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('items');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}

async function run<T>(mode: IDBTransactionMode, action: (items: IDBObjectStore) => IDBRequest): Promise<T> {
  const database = await open();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('items', mode);
    const request = action(transaction.objectStore('items'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

export const getItem = <T>(key: string) => run<T | undefined>('readonly', (items) => items.get(key));
export const setItem = (key: string, value: unknown) => run<void>('readwrite', (items) => items.put(value, key));
export const removeItem = (key: string) => run<void>('readwrite', (items) => items.delete(key));
