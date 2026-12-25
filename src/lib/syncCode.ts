/** Without characters that look alike. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const WORD = 10;

/**
 * The secret two devices share, short enough to type. Ten of 30 characters are 49 bits: whoever wants to take part in a sync has to
 * guess it in the few minutes that it is shown. Four digits would be guessed at once.
 */
export const makeWord = (random: Uint8Array) => Array.from(random.slice(0, WORD), (b) => LETTERS[b % LETTERS.length]).join('');

/** In two halves, which are easier to read. */
export const showWord = (word: string) => `${word.slice(0, WORD / 2)} ${word.slice(WORD / 2)}`;

/** The QR code also has the address of this device, so that it works without internet too. */
export const joinCode = (word: string, offer: string) => `${word} ${offer}`;

/** Reads what was typed or scanned. `offer` is null if only the word is known. */
export function readCode(text: string): { word: string; offer: string | null } {
  const at = text.indexOf('HIKE');
  const word = (at < 0 ? text : text.slice(0, at)).toUpperCase().replace(/[\s.-]/g, '');
  if (word.length !== WORD || [...word].some((c) => !LETTERS.includes(c))) {
    throw new Error(at < 0 ? `The code has ${WORD} letters and digits, without O, 0, I, 1, L and U.` : 'This is not a sync code of this app.');
  }
  return { word, offer: at < 0 ? null : text.slice(at).trim() };
}
