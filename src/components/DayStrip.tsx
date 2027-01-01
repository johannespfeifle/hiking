import { useRef } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { formatDistance, formatDuration, formatHeight } from '../lib/format';
import { timeFor } from '../lib/sports';
import type { Day, Sport } from '../lib/types';
import { Text } from './Text';
import { colors, styles } from './ui';

/** The days of a plan next to each other. Scrolls to the newest one. */
export function DayStrip({ days, sport, status }: { days: Day[]; sport: Sport; status: 'routing' | 'heights' | 'done' }) {
  const scroll = useRef<ScrollViewInstance>(null);
  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
    >
      {days.map((d, i) => (
        <View
          key={i}
          style={{ width: 104, paddingLeft: i ? 12 : 0, borderLeftWidth: i ? 1 : 0, borderColor: colors.line }}
        >
          <Text style={styles.statLabel}>Day {i + 1}</Text>
          <Text style={styles.value}>{status === 'routing' ? '…' : formatDistance(d.distance)}</Text>
          <Text style={styles.statLabel}>{status === 'done' ? `${formatHeight(d.ascent)} up` : '…'}</Text>
          <Text style={styles.statLabel}>
            {status === 'done' ? formatDuration(timeFor(sport, d.distance, d.ascent, d.descent)) : '…'}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}
