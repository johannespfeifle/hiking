import { getItem, replaceItem, setItem } from './browserStorage';

/** What the browser stores instead of the bytes themselves. */
export interface Sealed {
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

let key: Promise<CryptoKey> | undefined;

/** The browser keeps the key in a form that can be used, but not read, by this website. */
const getKey = () =>
  (key ??= (async () => {
    const kept = await getItem<CryptoKey>('key');
    if (kept) return kept;
    const made = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await setItem('key', made);
    return (await getItem<CryptoKey>('key'))!; // The stored one is what counts.
  })().catch((e) => {
    key = undefined; // Tries again the next time.
    throw e;
  }));

/** Browsers only encrypt on websites with https, and on the computer the page comes from. */
export const canSeal = typeof crypto !== 'undefined' && !!crypto.subtle;

export async function seal(bytes: Uint8Array<ArrayBuffer>): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await getKey(), bytes) };
}

export const unseal = async ({ iv, data }: Sealed) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await getKey(), data));

/** Takes the place of what was stored without encryption, in one step: whatever happens, one of the two is there. */
export async function replaceBySealed(plainName: string, name: string, bytes: Uint8Array<ArrayBuffer>) {
  const sealed = await seal(bytes);
  const back = await unseal(sealed);
  if (back.length !== bytes.length || back.some((byte, i) => byte !== bytes[i])) throw new Error('The encrypted data is not the same.');
  await replaceItem(plainName, name, sealed);
}
