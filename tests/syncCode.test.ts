import { expect, test } from 'vitest';
import { joinCode, makeWord, readCode, showWord, WORD } from '../src/lib/syncCode';

test('a word can be typed in many ways', () => {
  const word = makeWord(new Uint8Array([0, 1, 29, 30, 77, 128, 200, 255, 9, 14]));
  expect(word).toHaveLength(WORD);
  expect(word).toMatch(/^[2-9A-HJKMNP-TV-Z]+$/);
  for (const typed of [word, showWord(word), ` ${showWord(word).toLowerCase()} `, showWord(word).replace(' ', '-')]) {
    expect(readCode(typed)).toEqual({ word, offer: null });
  }
});

test('the scanned code also has the address', () => {
  expect(readCode(joinCode('23456789AB', 'HIKE1 o x y'))).toEqual({ word: '23456789AB', offer: 'HIKE1 o x y' });
});

test('refuses everything else', () => {
  for (const text of ['', '1234', '23456789A0', '23456789ABC', 'https://example.com', 'HIKE1 a x y']) expect(() => readCode(text)).toThrow();
});
