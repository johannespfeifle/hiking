import * as Location from 'expo-location';
import type { Spot } from '../lib/osmSearch';

/**
 * The search of the phone is made for addresses: it put the summit of the Faulhorn 5 km away, near Grindelwald. So it is
 * only asked if nothing else knows the text.
 */
export const askPhone = async (text: string): Promise<Spot[]> =>
  (await Location.geocodeAsync(text)).map((h) => ({ lat: h.latitude, lng: h.longitude }));
