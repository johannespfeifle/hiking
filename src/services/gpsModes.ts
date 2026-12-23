import { Accuracy } from 'expo-location';

/**
 * What costs power on a hike is, in this order: the screen, the GPS receiver, and waking the app.
 * `batch` is how long points are collected with the screen off when no route is followed.
 */
export const GPS_MODES = {
  saver: {
    name: 'Saver', accuracy: Accuracy.Balanced, distance: 30, batch: 300_000, maxAccuracy: 120,
    text: 'Lets the phone use GPS less. The track is rough, and wrong turns are noticed later.',
  },
  normal: {
    name: 'Normal', accuracy: Accuracy.High, distance: 10, batch: 120_000, maxAccuracy: 35,
    text: 'A point every 10 m. Right for most hikes.',
  },
  detail: {
    name: 'Detailed', accuracy: Accuracy.Highest, distance: 5, batch: 120_000, maxAccuracy: 35,
    text: 'A point every 5 m with the best accuracy. Uses the most power.',
  },
} as const;

export type GpsMode = keyof typeof GPS_MODES;
export const toGpsMode = (v: string | null): GpsMode => (v === 'saver' || v === 'detail' ? v : 'normal');
