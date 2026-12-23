import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { formatDistance } from '../lib/format';
import type { Ground, Pt, WayType } from '../lib/types';
import { wayLengths } from '../lib/ways';
import { Text } from './Text';
import { colors, groundColors, styles } from './ui';

const GROUNDS: Record<Ground, string> = { path: 'Path', gravel: 'Gravel', paved: 'Asphalt' };
const TYPES: Record<WayType, [name: string, color: string]> = {
  trail: ['Hiking trail', '#b98d58'],
  mountain: ['Mountain trail', '#dcbf94'],
  foot: ['Footpath', '#c3c9d6'],
  track: ['Track', '#8d95a8'],
  minor: ['Side street', '#6d7f86'],
  road: ['Road', '#596073'],
  main: ['Main road', '#dfc25f'],
};

type Part = { name: string; color: string; metres: number };

function Bar({ parts }: { parts: Part[] }) {
  return (
    <View style={{ flexDirection: 'row', height: 10, gap: 2 }}>
      {parts.map((p) => (
        <View key={p.name} style={{ flexGrow: p.metres, flexBasis: 0, minWidth: 3, backgroundColor: p.color }} />
      ))}
    </View>
  );
}

/** The ground of a route in the colors of its line on the map, and the types of ways. */
export function WaySummary({ days, compact, routing }: { days: Pt[][]; compact?: boolean; routing?: boolean }) {
  const [open, setOpen] = useState(!compact);
  const lengths = wayLengths(days);
  if (!lengths) return null;
  // Sections that are still loading are not unknown yet, and a few metres next to a trail are not worth a line.
  const unknown = routing || lengths.unknown < 50 ? 0 : lengths.unknown;
  const rest: Part = { name: 'Unknown', color: groundColors.unknown, metres: unknown };
  const worth = (p: Part) => p.metres >= 1;
  const ground = [
    ...(Object.keys(GROUNDS) as Ground[]).map((g) => ({ name: GROUNDS[g], color: groundColors[g], metres: lengths.ground[g] })),
    rest,
  ].filter(worth);
  const types = [
    ...(Object.keys(TYPES) as WayType[])
      .map((t) => ({ name: TYPES[t][0], color: TYPES[t][1], metres: lengths.type[t] }))
      .sort((a, b) => b.metres - a.metres),
    rest,
  ].filter(worth);
  const percent = (m: number) => {
    const share = (m / (lengths.known + unknown)) * 100;
    return share < 1 ? '< 1 %' : `${Math.round(share)} %`;
  };

  return (
    <View style={{ gap: 10 }}>
      {!compact && <Text style={styles.heading}>Ground</Text>}
      <Bar parts={ground} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 }}>
        {ground.map((p) => (
          <View key={p.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 12, height: 12, backgroundColor: p.color }} />
            <Text style={[styles.small, { color: colors.text }]}>{p.name}</Text>
            <Text style={styles.small}>{percent(p.metres)}</Text>
          </View>
        ))}
      </View>
      {compact ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 }}
        >
          <Text style={[styles.small, { color: colors.text }]}>Types of ways</Text>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
        </Pressable>
      ) : (
        <Text style={[styles.heading, { marginTop: 8 }]}>Types of ways</Text>
      )}
      {open && (
        <>
          <Bar parts={types} />
          <View style={{ gap: compact ? 4 : 10 }}>
            {types.map((p) => (
              <View key={p.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ width: 12, height: 12, backgroundColor: p.color }} />
                <Text style={[compact ? styles.small : styles.text, { flex: 1, color: colors.text }]}>{p.name}</Text>
                <Text style={compact ? styles.small : styles.rowDetail}>{p.metres < 100 ? '< 100 m' : formatDistance(p.metres)}</Text>
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  );
}
