/** Faster than this, only the direction counts. */
const FLICK = 0.25; // screen points per ms

/** Where a window goes when the finger lets go. `low` is its usual height, `max` all there is. `speed` is positive on the way down. */
export function whereTo({ height, low, max, tall, speed }: {
  height: number; low: number; max: number; tall: boolean; speed: number;
}): 'tall' | 'low' | 'small' {
  if (speed < -FLICK) return height < low * 0.9 ? 'low' : 'tall';
  if (speed > FLICK) return height > low ? 'low' : 'small';
  // A small part of the way is enough.
  if (height < low * 0.82) return 'small';
  return height > low + (max - low) * (tall ? 3 / 4 : 1 / 4) ? 'tall' : 'low';
}
