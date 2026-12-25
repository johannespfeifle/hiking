import Constants from 'expo-constants';

/** Comes with the web version itself. Symbols need a full address. */
export const mapFiles = `${location.origin}${process.env.EXPO_BASE_URL ?? ''}/map`;
export const mapTiles: string = Constants.expoConfig?.extra?.mapTiles ?? '';
