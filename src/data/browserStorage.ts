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

type Action = (items: IDBObjectStore) => IDBRequest;

async function run<T>(mode: IDBTransactionMode, action: Action): Promise<T> {
  const connection = open();
  try {
    return await attempt(connection, mode, action);
  } catch (e) {
    if ((e as Error | null)?.name === 'QuotaExceededError') throw e;
    // Safari on iPhones cuts the connection while the page is in the background, and it stays cut.
    if (opened === connection) opened = undefined;
    connection.then((database) => database.close(), () => {});
    return attempt(open(), mode, action);
  }
}

async function attempt<T>(connection: Promise<IDBDatabase>, mode: IDBTransactionMode, action: Action): Promise<T> {
  const database = await connection;
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('items', mode);
    const request = action(transaction.objectStore('items'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

export const getItem = <T>(key: string) => run<T | undefined>('readonly', (items) => items.get(key));
export const setItem = (key: string, value: unknown) => run<void>('readwrite', (items) => items.put(value, key));
/** Both or nothing. */
export const replaceItem = (old: string, key: string, value: unknown) =>
  run<void>('readwrite', (items) => {
    items.delete(old);
    return items.put(value, key);
  });
export const removeItem = (key: string) => run<void>('readwrite', (items) => items.delete(key));
