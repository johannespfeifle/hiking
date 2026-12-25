import type { Spot } from '../lib/osmSearch';

/** Browsers have no search of their own. */
export const askPhone = async (_: string): Promise<Spot[]> => [];
