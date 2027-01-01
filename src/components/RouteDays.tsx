import { Pressable, View } from 'react-native';
import { useStore } from '../data';
import { dayPoints } from '../lib/days';
import { formatDistance, formatDuration, formatHeight } from '../lib/format';
import { distance } from '../lib/geo';
import { timeFor, toSport } from '../lib/sports';
import type { Pt, Route } from '../lib/types';
import { Profile } from './Profile';
import { Text } from './Text';
import { Button, colors, Icon, Stats, styles } from './ui';

const NEAR = 150; // m

/** The days of a multi-day route. Tapping a day opens its details, and the button of the page then starts that one. */
export function RouteDays({ route, open, onOpen, onShow }: {
  route: Route; open: number | null; onOpen: (day: number | null) => void; onShow: (points: Pt[]) => void;
}) {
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
              aria-expanded={isOpen}
              onPress={() => onOpen(isOpen ? null : i)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.statLabel} numberOfLines={1}>
                  Day {i + 1}{stop ? `, to ${stop.name}` : ''}
                </Text>
                <Text style={styles.value}>{formatDistance(day.distance)}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.text}>{formatDuration(timeFor(toSport(route.sport), day.distance, day.ascent, day.descent))}</Text>
                <Text style={styles.statLabel}>{formatHeight(day.ascent)} up</Text>
              </View>
              <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
            </Pressable>
            {isOpen && (
              <View style={{ gap: 12 }}>
                <Stats items={[['Ascent', formatHeight(day.ascent)], ['Descent', formatHeight(day.descent)]]} />
                <View style={styles.buttons}>
                  <Button title={`Show day ${i + 1} on map`} onPress={() => onShow(parts[i])} />
                </View>
                <Profile points={parts[i]} color={colors.route} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
