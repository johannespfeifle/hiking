import { store } from '../data';
import { toSport } from '../lib/sports';
import type { Sport } from '../lib/types';

/** A browser stops as soon as the screen turns off, so hikes are only recorded in the phone app. */
export const canRecord = false;
const refuse = async () => {
  throw new Error('Hikes are recorded in the app on your phone. Sync brings them here.');
};
export const lastSport = (): Sport => toSport(store.getSetting('sport'));
export const startHike: (sport?: Sport) => Promise<void> = refuse;
export const changeSport: (sport: Sport) => Promise<void> = refuse;
export const pauseHike: (id: string) => Promise<void> = refuse;
export const resumeHike: (id: string) => Promise<void> = refuse;
export const finishHike: (id: string) => Promise<void> = refuse;
export const updateGps = async () => {};
export const setDetail = (_: number) => {};
export const batteryUse = (_: string): number | null => null;
export const recoverHike = async () => void store.activeHike();
