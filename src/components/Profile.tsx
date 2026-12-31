import { useMemo, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { formatDistance } from '../lib/format';
import { placeLabels, profileOf, shapesOf, type Profile as Heights } from '../lib/profile';
import type { Pt } from '../lib/types';
import { useProfile } from '../services/useProfiles';
import type { Mark } from '../services/usePointNames';
import { Text } from './Text';
import { colors, groundColors, styles } from './ui';

const STEPS = 150;
/** Room for the points of a route at both ends, and for the text above the highest point. */
const SIDE = 5;
const ABOVE = 25;
const BELOW = 7;
const TEXT = 18;
/** About the width of "2666 m". */
const HEIGHT_LABEL = 50;
/** At least this many metres are shown, so that a flat walk does not look like a mountain. */
const LEAST = 50;
const NONE: Mark[] = [];

/** `color` is for a line without any known ground. With `routing`, parts of it are only not known yet. */
function Shapes({ heights, x, y, bottom, color, routing, stroke }: {
  heights: Pick<Heights, 'heights' | 'grounds'>; x: (share: number) => number; y: (height: number) => number; bottom: number; color: string;
  routing?: boolean; stroke: number;
}) {
  return shapesOf(heights, x, y, bottom).map(({ ground, line, area }) => {
    const own = ground === null || (routing && ground === 'unknown') ? color : groundColors[ground];
    return [
      <Path key={`${ground}-area`} d={area} fill={own} fillOpacity={0.28} />,
      <Path key={`${ground}-line`} d={line} stroke={own} strokeWidth={stroke} fill="none" strokeLinejoin="round" strokeLinecap="round" />,
    ];
  });
}

/**
 * The heights along a route in the colors of its line on the map, with its points and their names. `color` is that of a line without any known ground.
 * For a plan, it is there already before the heights are, so that nothing moves when they arrive.
 */
export function Profile({ points, color, marks = NONE, height = 90, plan }: {
  points: Pt[]; color: string; marks?: Mark[]; height?: number; plan?: { routing: boolean };
}) {
  const [width, setWidth] = useState(0);
  const profile = useMemo(() => profileOf(points, STEPS), [points]);
  if (!profile || (!plan && profile.heights.length === 0 && !profile.grounds)) return null;

  const { total, grounds, highest, lowest } = profile;
  const known = profile.heights.length > 0;
  const heights = known ? profile.heights : Array.from({ length: STEPS + 1 }, () => 0);
  const range = Math.max(LEAST, highest.height - lowest.height);
  const x = (share: number) => SIDE + share * (width - 2 * SIDE);
  const y = (h: number) => (known ? height - BELOW - ((h - lowest.height) / range) * (height - ABOVE - BELOW) : height * 0.6);
  const heightAt = (share: number) => heights[Math.round(share * STEPS)];

  /** A height stands above the line. */
  const label = ({ height: h, at }: Heights['highest']) => {
    const left = Math.min(width - HEIGHT_LABEL, Math.max(0, x(at) - HEIGHT_LABEL / 2));
    const share = (px: number) => Math.min(STEPS, Math.max(0, Math.round(((px - SIDE) / (width - 2 * SIDE)) * STEPS)));
    const top = Math.min(y(h), ...heights.slice(share(left), share(left + HEIGHT_LABEL) + 1).map(y)) - TEXT - 7;
    return { text: `${Math.round(h)} m`, left, top: Math.max(0, top) };
  };
  const high = label(highest);
  const low = label(lowest);
  const apart = Math.abs(high.left - low.left) > HEIGHT_LABEL + 6 || Math.abs(high.top - low.top) > TEXT;
  const [first, last] = [marks[0], marks[marks.length - 1]];
  const names = placeLabels(
    [{ at: 0, text: first?.name || '0 km' }, ...marks.slice(1, -1).map((m) => ({ at: m.at, text: m.name ?? '' })), { at: 1, text: last?.name || formatDistance(total) }],
    width,
  );

  return (
    <View
      accessible
      accessibilityLabel={known ? `Height profile from ${Math.round(lowest.height)} to ${Math.round(highest.height)} metres` : 'The ground along the route'}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: height + TEXT }}
    >
      {width > 0 && (
        <>
          <Svg width={width} height={height}>
            <Shapes heights={{ heights, grounds }} x={x} y={y} bottom={height} color={color} routing={plan?.routing} stroke={3} />
            {marks.map((m, i) => <Circle key={i} cx={x(m.at)} cy={y(heightAt(m.at))} r={4.5} fill="#fff" stroke="#1f6fe0" strokeWidth={2.5} />)}
          </Svg>
          {known && [high, ...(apart ? [low] : [])].map(({ text, left, top }, i) => (
            <Text key={i} numberOfLines={1} style={[styles.small, { position: 'absolute', left, top, width: HEIGHT_LABEL, textAlign: left === 0 ? 'left' : left === width - HEIGHT_LABEL ? 'right' : 'center' }]}>
              {text}
            </Text>
          ))}
          {names.map((n, i) => (
            <Text key={i} numberOfLines={1} style={[styles.small, { position: 'absolute', top: height, left: n.left, width: n.width, textAlign: n.at === 0 ? 'left' : n.at === 1 ? 'right' : 'center' }]}>
              {n.text}
            </Text>
          ))}
        </>
      )}
    </View>
  );
}

const SMALL = { width: 118, height: 36 };
/** Metres from the bottom to the top. The same for every entry of a list, so that a high one looks high. */
const SCALE = 1500;

/** For the entries of a list. */
export function SmallProfile({ type, id, updatedAt }: { type: 'route' | 'hike'; id: string; updatedAt: number }) {
  const profile = useProfile(type, id, updatedAt);
  const { width, height } = SMALL;
  if (!profile?.heights.length) return <View style={SMALL} />;
  const { lowest, highest } = profile;
  const scale = (height - 5) / Math.max(SCALE, highest.height - lowest.height);
  return (
    <View aria-hidden>
      <Svg width={width} height={height}>
        <Shapes
          heights={profile}
          x={(share) => 1 + share * (width - 2)}
          y={(h) => height - 3 - (h - lowest.height) * scale}
          bottom={height}
          color={type === 'route' ? colors.route : colors.track}
          stroke={2}
        />
      </Svg>
    </View>
  );
}
