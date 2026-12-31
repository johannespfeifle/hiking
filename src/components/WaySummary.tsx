import { View } from 'react-native';
import type { Ground, Pt, WayType } from '../lib/types';
import { wayLengths, type WayLengths } from '../lib/ways';
import { Text } from './Text';
import { colors, groundColors, Section, styles } from './ui';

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

/** What the colors mean, in a row that wraps. */
function Legend({ parts }: { parts: Part[] }) {
  const total = parts.reduce((sum, p) => sum + p.metres, 0);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 }}>
      {parts.map((p) => {
        const share = (p.metres / total) * 100;
        return (
          <View key={p.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: p.color }} />
            <Text style={[styles.small, { color: colors.text }]}>{p.name}</Text>
            <Text style={styles.small}>{share < 1 ? '< 1 %' : `${Math.round(share)} %`}</Text>
          </View>
        );
      })}
    </View>
  );
}

/** Without what is not worth a line: a few metres next to a trail. Sections that are still loading are not unknown yet either. */
const worth = (parts: Part[], { unknown }: WayLengths, routing?: boolean) =>
  [...parts, { name: 'Unknown', color: groundColors.unknown, metres: routing || unknown < 50 ? 0 : unknown }].filter((p) => p.metres >= 1);

/** The ground of a route in the colors of its profile and of its line on the map. */
export function GroundLegend({ days, routing }: { days: Pt[][]; routing?: boolean }) {
  const lengths = wayLengths(days);
  if (!lengths) return null;
  return <Legend parts={worth((Object.keys(GROUNDS) as Ground[]).map((g) => ({ name: GROUNDS[g], color: groundColors[g], metres: lengths.ground[g] })), lengths, routing)} />;
}

export function WayTypes({ days, routing }: { days: Pt[][]; routing?: boolean }) {
  const lengths = wayLengths(days);
  if (!lengths) return null;
  const types = (Object.keys(TYPES) as WayType[])
    .map((t) => ({ name: TYPES[t][0], color: TYPES[t][1], metres: lengths.type[t] }))
    .sort((a, b) => b.metres - a.metres);
  const parts = worth(types, lengths, routing);
  return (
    <Section title="Types of ways">
      <Bar parts={parts} />
      <Legend parts={parts} />
    </Section>
  );
}
