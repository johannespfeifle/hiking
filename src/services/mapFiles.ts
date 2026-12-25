import Constants from 'expo-constants';

/** The address of the folder public/map in the web version, from app.config.js. */
export const mapFiles: string = Constants.expoConfig?.extra?.mapFiles ?? '';
/** The address of our own tiles, or nothing if there are none. */
export const mapTiles: string = Constants.expoConfig?.extra?.mapTiles ?? '';
