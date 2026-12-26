import { expect, test } from 'vitest';
import { whereTo } from '../src/lib/sheet';

const low = { low: 400, max: 700, tall: false, speed: 0 };
const tall = { ...low, tall: true };

test('a quick swipe goes one step in its direction, however short it is', () => {
  expect(whereTo({ ...low, height: 412, speed: -0.8 })).toBe('tall');
  expect(whereTo({ ...low, height: 390, speed: 0.8 })).toBe('small');
  expect(whereTo({ ...tall, height: 680, speed: 0.8 })).toBe('low');
  expect(whereTo({ ...tall, height: 300, speed: 0.8 })).toBe('small');
  // Changed their mind on the way.
  expect(whereTo({ ...low, height: 600, speed: 0.8 })).toBe('low');
  expect(whereTo({ ...low, height: 200, speed: -0.8 })).toBe('low');
});

test('a slow one goes to where the window is nearly', () => {
  expect(whereTo({ ...low, height: 420 })).toBe('low');
  expect(whereTo({ ...low, height: 520 })).toBe('tall');
  expect(whereTo({ ...tall, height: 680 })).toBe('tall');
  expect(whereTo({ ...tall, height: 580 })).toBe('low');
  expect(whereTo({ ...low, height: 350 })).toBe('low');
  expect(whereTo({ ...low, height: 200 })).toBe('small');
});

test('a tall window beside the map does not have to be pulled far', () => {
  expect(whereTo({ height: 595, low: 680, max: 680, tall: false, speed: 0 })).toBe('small');
  expect(whereTo({ height: 640, low: 680, max: 680, tall: false, speed: 0 })).toBe('low');
});
