import { decodeLine } from './stops';

/** The file that scripts/railways.py builds: lines as short text, 4 decimals. Main lines have a second track. */
export interface Railways {
  main: string[];
  other: string[];
}

/** From this zoom on the maps show the tracks themselves, and more exactly. */
export const RAILWAYS_UNTIL = 13;

export function railwayLines({ main, other }: Railways): GeoJSON.FeatureCollection {
  const features = (texts: string[], isMain: boolean) =>
    texts.map((text): GeoJSON.Feature => ({
      type: 'Feature', properties: { main: isMain }, geometry: { type: 'LineString', coordinates: decodeLine(text, 4) },
    }));
  return { type: 'FeatureCollection', features: [...features(other, false), ...features(main, true)] };
}
