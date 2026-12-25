import * as Location from 'expo-location';
import { distance } from '../lib/geo';
import type { Spot } from '../lib/osmSearch';

/** Finds something within so many metres. That is for shops and addresses, which the phone knows well. */
export const findPlace = async (text: string, near: Spot & { within: number }): Promise<Spot | null> =>
  (await askPhone(text)).find((h) => distance(h, near) < near.within) ?? null;

/**
 * The search of the phone is made for addresses: it put the summit of the Faulhorn 5 km away, near Grindelwald. So it is
 * only asked if nothing else knows the text.
 */
export const askPhone = async (text: string): Promise<Spot[]> =>
  (await Location.geocodeAsync(text)).map((h) => ({ lat: h.latitude, lng: h.longitude }));
