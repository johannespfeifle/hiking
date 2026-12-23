import type { SavedMap } from './offlineMaps';

export const canSaveMaps = false;
const NONE: SavedMap[] = [];
export const useSavedMaps = () => NONE;
export const saveMap = async (..._: unknown[]) => {};
export const removeMap = async (_: string) => {};
