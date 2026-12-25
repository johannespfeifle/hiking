import { Platform } from 'react-native';
import { RAILWAYS_UNTIL } from '../lib/railways';
import { stopColors } from '../lib/stops';
import { GeoJSONSource, Layer } from './map';

/** Main lines are thicker, so that the network is easy to read from far away. */
const width = (more: number) => [
  'interpolate', ['linear'], ['zoom'],
  5, ['+', more * 0.5, ['case', ['get', 'main'], 1.3, 0.5]],
  8, ['+', more, ['case', ['get', 'main'], 3.2, 1.5]],
  12, ['+', more, ['case', ['get', 'main'], 4, 2.5]],
];
const EDGE = width(2);
const LINE = width(0);
/** They give way to the tracks on the map itself. */
const opacity = (value: number) => ['interpolate', ['linear'], ['zoom'], RAILWAYS_UNTIL - 1, value, RAILWAYS_UNTIL, 0];

interface Props {
  data: GeoJSON.FeatureCollection;
  visible: boolean;
  /** The layer that they go below. */
  beforeId?: string;
  /** While the lines of one stop are shown, the others step back. */
  faint: boolean;
}

export function RailwayLines({ data, visible, faint, beforeId }: Props) {
  const layout = { 'line-join': 'round', 'line-cap': 'round', visibility: visible ? 'visible' : 'none' } as const;
  return (
    <GeoJSONSource
      id="railways"
      data={data}
      maxzoom={RAILWAYS_UNTIL - 1}
      // The browser shows this on the map, the app in the list of layers.
      {...(Platform.OS === 'web' && { attribution: '© OpenStreetMap, Overture Maps' })}
    >
      <Layer
        id="railways-edge"
        beforeId={beforeId}
        type="line"
        maxzoom={RAILWAYS_UNTIL}
        layout={layout}
        paint={{ 'line-color': '#fff', 'line-width': EDGE as never, 'line-opacity': opacity(faint ? 0 : 0.8) as never }}
      />
      <Layer
        id="railways"
        beforeId={beforeId}
        type="line"
        maxzoom={RAILWAYS_UNTIL}
        layout={layout}
        paint={{ 'line-color': stopColors.train, 'line-width': LINE as never, 'line-opacity': opacity(faint ? 0.35 : 1) as never }}
      />
    </GeoJSONSource>
  );
}
