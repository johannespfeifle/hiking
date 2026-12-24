import * as Location from 'expo-location';
import { distance } from '../lib/geo';
import { osmSearchUrl, readOsmHit, type Spot } from '../lib/osmSearch';
import { APP_NAME, getJson } from './request';

/**
 * The search of the phone is made for addresses: it put the summit of the Faulhorn 5 km away, near Grindelwald. So
 * OpenStreetMap comes first, and the phone only helps if that finds nothing or does not answer.
 * With `near`, only finds something within that many metres. That is for shops and addresses, which the phone knows well.
 */
export async function findPlace(text: string, near?: Spot & { within: number }): Promise<Spot | null> {
  if (near) return (await askPhone(text)).find((h) => distance(h, near) < near.within) ?? null;
  const hit = await getJson(osmSearchUrl(text), 'The search', APP_NAME).then(readOsmHit).catch(() => null);
  return hit ?? (await askPhone(text))[0] ?? null;
}

const askPhone = async (text: string): Promise<Spot[]> =>
  (await Location.geocodeAsync(text)).map((h) => ({ lat: h.latitude, lng: h.longitude }));
