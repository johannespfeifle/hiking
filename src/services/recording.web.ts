import { store } from '../data';

/** A browser stops as soon as the screen turns off, so hikes are only recorded in the phone app. */
export const canRecord = false;
const refuse = async () => {
  throw new Error('Hikes are recorded in the app on your phone. Sync brings them here.');
};
export const startHike: () => Promise<void> = refuse;
export const pauseHike: (id: string) => Promise<void> = refuse;
export const resumeHike: (id: string) => Promise<void> = refuse;
export const finishHike: (id: string) => Promise<void> = refuse;
export const updateGps = async () => {};
export const batteryUse = (_: string): { perHour: number | null; saver: boolean } => ({ perHour: null, saver: false });
export const recoverHike = async () => void store.activeHike();
