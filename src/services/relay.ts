import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';

/**
 * Passes one short message each way between two devices that know the same word, so that they can find each other. It goes through
 * ntfy.sh, a free service for short messages without an account. The service sees neither the word nor what the messages say: they are
 * encrypted with a key made from the word, and so is the name of the topic. What is synced never goes this way.
 *
 * ntfy.sh takes no messages from pages of other websites (403 "blocked"), so a browser can only listen. The iPhone app can do both.
 */
const HOST = 'ntfy.sh';
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface Mailbox {
  post: (text: string) => Promise<void>;
  /** The first message that fits, also one from before. */
  next: (fits: (text: string) => boolean, patience: number) => Promise<string>;
  close: () => void;
}

export async function openMailbox(word: string): Promise<Mailbox> {
  const digest = (use: string) => digestStringAsync(CryptoDigestAlgorithm.SHA256, `hiking sync ${use} ${word}`);
  const topic = `hike-${(await digest('topic')).slice(0, 40)}`;
  const key = await AESEncryptionKey.import(await digest('key'), 'hex');

  const seal = async (text: string) => (await aesEncryptAsync(new TextEncoder().encode(text), key)).combined('base64');
  const unseal = async (text: string) => new TextDecoder().decode(await aesDecryptAsync(AESSealedData.fromCombined(text), key));

  let closed = false;
  let socket: WebSocket | undefined;
  return {
    async post(text) {
      const body = await seal(text);
      // A phone that just joined the Wi-Fi often fails at first.
      for (let left = 2; ; left--) {
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), 5000);
        try {
          const res = await fetch(`https://${HOST}/${topic}`, { method: 'POST', body, signal: abort.signal });
          if (res.ok) return;
          throw new Error(`${HOST} did not take the message (${res.status}).`);
        } catch (e) {
          if (left === 0 || closed) throw e;
        } finally {
          clearTimeout(timer);
        }
        await pause(1000);
      }
    },
    async next(fits, patience) {
      const until = Date.now() + patience;
      while (!closed && Date.now() < until) {
        const found = await new Promise<string | null>((resolve) => {
          const s = new WebSocket(`wss://${HOST}/${topic}/ws?since=all`);
          socket = s;
          // Not left to the socket, which may never say that it is closed.
          const timer = setTimeout(() => resolve(null), Math.max(0, until - Date.now()));
          s.onmessage = async ({ data }) => {
            try {
              const { event, message } = JSON.parse(data);
              if (event !== 'message') return;
              const text = await unseal(message);
              if (fits(text)) resolve(text);
            } catch {
              // Not from the other device.
            }
          };
          s.onerror = () => s.close();
          s.onclose = () => {
            clearTimeout(timer);
            resolve(null);
          };
        });
        socket?.close();
        if (found !== null) return found;
        // The phone was locked for a moment, or the connection broke.
        await pause(1500);
      }
      throw new Error('The other device did not answer.');
    },
    close() {
      closed = true;
      socket?.close();
    },
  };
}
