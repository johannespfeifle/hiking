import { Pressable, View } from 'react-native';
import { ALL_SPORTS, SPORTS } from '../lib/sports';
import type { Sport } from '../lib/types';
import { Text } from './Text';
import { colors, CONTROL, styles } from './ui';

/** Open above the menu with a tap on the circle, and each one starts a recording. During one, they change what that is, and `now` is it. */
export function SportButtons({ now, onPick }: { now: Sport | null; onPick: (sport: Sport) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, padding: 8, paddingBottom: 4 }}>
      {ALL_SPORTS.map((s) => (
        <Pressable
          key={s}
          accessibilityRole="button"
          aria-pressed={now ? s === now : undefined}
          onPress={() => onPick(s)}
          style={({ pressed }) => [styles.button, { flex: 1, minHeight: CONTROL }, s === now && { backgroundColor: colors.text }, pressed && { opacity: 0.5 }]}
        >
          <Text style={[styles.text, s === now && { color: colors.background }]}>{SPORTS[s].name}</Text>
        </Pressable>
      ))}
    </View>
  );
}
