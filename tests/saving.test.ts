import { expect, test } from 'vitest';
import { needsSaver } from '../src/lib/saving';

test('the saver starts with a low battery and does not switch back and forth', () => {
  expect(needsSaver(false, 0.5)).toBe(false);
  expect(needsSaver(false, 0.2)).toBe(true);
  expect(needsSaver(false, 0.22)).toBe(false);
  expect(needsSaver(true, 0.22)).toBe(true);
  expect(needsSaver(true, 0.4)).toBe(false);
  expect(needsSaver(false, null)).toBe(false);
});
