import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useStore } from '../data';
import { dayPoints } from '../lib/days';
import { formatDistance, formatDuration, formatHeight } from '../lib/format';
import { distance, walkingTimeMs } from '../lib/geo';
import type { Pt, Route } from '../lib/types';
import { ElevationProfile } from './ElevationProfile';
import { Text } from './Text';
import { Button, colors, Stats, styles } from './ui';

const NEAR = 150; // m

/** The days of a multi-day route. Tapping a day opens its details. */
export function RouteDays({ route, onShow, onWalk }: {
  route: Route; onShow: (points: Pt[]) => void; onWalk?: (day: number) => void;
}) {
  const [open, setOpen] = useState<number | null>(0);
  const places = useStore((s) => s.places());
  const parts = dayPoints(route.points, route.days);

  return (
    <View>
      {route.days.map((day, i) => {
        const end = parts[i][parts[i].length - 1];
        const stop = places.find((p) => distance(p, end) <= NEAR);
        const isOpen = open === i;
        return (
          <View key={i} style={{ borderBottomWidth: 1, borderColor: colors.line, paddingBottom: isOpen ? 14 : 0 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              onPress={() => setOpen(isOpen ? null : i)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.statLabel} numberOfLines={1}>
                  Day {i + 1}{stop ? `, to ${stop.name}` : ''}
                </Text>
                <Text style={[styles.value, { fontSize: 26 }]}>{formatDistance(day.distance)}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.text}>{formatDuration(walkingTimeMs(day.distance, day.ascent, day.descent))}</Text>
                <Text style={styles.statLabel}>{formatHeight(day.ascent)} up</Text>
              </View>
              <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
            </Pressable>
            {isOpen && (
              <View style={{ gap: 12 }}>
                <Stats items={[['Ascent', formatHeight(day.ascent)], ['Descent', formatHeight(day.descent)]]} />
                <ElevationProfile points={parts[i]} />
                <View style={styles.buttons}>
                  {onWalk && <Button title={`Start day ${i + 1}`} icon="walk-outline" kind="primary" onPress={() => onWalk(i)} />}
                  <Button title={`Show day ${i + 1} on map`} icon="map-outline" onPress={() => onShow(parts[i])} />
                </View>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
