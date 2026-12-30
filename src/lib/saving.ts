/** When a recording can do with less GPS. */

const LOW_BATTERY = 0.2;

/**
 * A little more charge is needed to leave the saver again, so that it does not switch back and forth. Nothing else starts it: an exact
 * track matters more, and no log shows yet that the saver saves much.
 */
export const needsSaver = (saving: boolean, level: number | null) =>
  level !== null && level <= (saving ? LOW_BATTERY + 0.05 : LOW_BATTERY);

/** What a hike may take of the battery in an hour, whatever else the phone does meanwhile: half of it in 8 hours. */
export const GOAL = 0.5 / 8;
