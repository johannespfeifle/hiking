import * as Location from 'expo-location';
import { distance } from '../lib/geo';

type Spot = { lat: number; lng: number };

/** Uses the search of the phone. With `near`, only finds something within that many metres. */
export async function findPlace(text: string, near?: Spot & { within: number }): Promise<Spot | null> {
  const hits = (await Location.geocodeAsync(text)).map((h) => ({ lat: h.latitude, lng: h.longitude }));
  return (near ? hits.find((h) => distance(h, near) < near.within) : hits[0]) ?? null;
}
