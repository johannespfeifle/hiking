import { osmSearchUrl, readOsmHit, type Spot } from '../lib/osmSearch';
import { getJson } from './request';

/** Browsers have no search of their own, so this asks OpenStreetMap. With `near`, only within that many metres. */
export async function findPlace(text: string, near?: Spot & { within: number }): Promise<Spot | null> {
  return readOsmHit(await getJson(osmSearchUrl(text, near), 'The search'));
}
