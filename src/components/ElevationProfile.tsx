import { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Text } from './Text';
import Svg, { Line, Path } from 'react-native-svg';
import { formatDistance } from '../lib/format';
import { distance } from '../lib/geo';
import type { Pt } from '../lib/types';
import { colors, styles, WIDE } from './ui';

export function ElevationProfile({ points }: { points: Pt[] }) {
  // Lower on a computer, so that all of a route is in view.
  const height = useWindowDimensions().width >= WIDE ? 70 : 110;
  const [width, setWidth] = useState(0);

  const profile = useMemo(() => {
    const samples: { d: number; ele: number }[] = [];
    let total = 0;
    points.forEach((p, i) => {
      if (i > 0) total += distance(points[i - 1], p);
      if (p.ele !== null) samples.push({ d: total, ele: p.ele });
    });
    if (samples.length < 2 || total === 0) return null;
    const step = Math.max(1, Math.floor(samples.length / 300));
    const heights = samples.map((s) => s.ele);
    return {
      total,
      samples: samples.filter((_, i) => i % step === 0 || i === samples.length - 1),
      min: heights.reduce((a, b) => Math.min(a, b)),
      max: heights.reduce((a, b) => Math.max(a, b)),
    };
  }, [points]);

  if (!profile) return null;
  // At least 50 m of range, so that a flat walk does not look like a mountain.
  const range = Math.max(50, profile.max - profile.min);
  const xy = profile.samples.map(({ d, ele }) => {
    const x = (d / profile.total) * width;
    const y = height - 4 - ((ele - profile.min) / range) * (height - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = `M${xy.join('L')}`;

  return (
    <View
      accessible
      accessibilityLabel={`Elevation profile from ${Math.round(profile.min)} to ${Math.round(profile.max)} metres`}
    >
      <Text style={styles.small}>{Math.round(profile.max)} m highest point</Text>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
        {width > 0 && (
          <Svg width={width} height={height}>
            <Path d={`${line}L${width},${height}L0,${height}Z`} fill={colors.fill} />
            <Path d={line} stroke={colors.text} strokeWidth={2} fill="none" strokeLinejoin="round" />
            <Line x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} stroke={colors.line} />
          </Svg>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={styles.small}>{Math.round(profile.min)} m lowest point</Text>
        <Text style={styles.small}>{formatDistance(profile.total)}</Text>
      </View>
    </View>
  );
}
