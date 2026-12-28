import type { ReactNode } from 'react';
import { Image, Linking, Pressable, useWindowDimensions, View } from 'react-native';
import { formatTime } from '../lib/format';
import { SOURCES_URL, stopColors, type Departure, type MapStop, type StopLine } from '../lib/stops';
import { useSheet } from '../services/useSheet';
import { WindowTitle } from './Menu';
import { SheetScroll } from './Sheet';
import { STOP_ICONS } from './stopIcons';
import { Text } from './Text';
import { attempt, Button, STRONG, styles } from './ui';

/** With the weekday where the day changes. */
function times(departures: Departure[]): string[] {
  let day = new Date().toDateString();
  return departures.map(({ time, delay, cancelled }) => {
    const date = new Date(time);
    const sameDay = date.toDateString() === day;
    day = date.toDateString();
    return [
      !sameDay && date.toLocaleDateString(undefined, { weekday: 'short' }),
      formatTime(time - (delay ?? 0) * 60000),
      cancelled ? 'cancelled' : !!delay && `${delay > 0 ? '+' : ''}${delay}`,
    ].filter(Boolean).join(' ');
  });
}

function Line({ line, open, onPress }: { line: StopLine; open: boolean; onPress: () => void }) {
  const all = times(line.departures);
  const { platform } = line.departures[0];
  const detail = [line.from, platform && `Platform ${platform}`].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      aria-expanded={open}
      onPress={onPress}
      style={({ pressed }) => [{ flexDirection: 'row', gap: 10, minHeight: 36 }, pressed && { opacity: 0.6 }]}
    >
      <View style={{ minWidth: 46, height: 24, borderRadius: 7, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: stopColors[line.kind] }}>
        {line.name ? (
          <Text style={[styles.small, { color: '#fff', fontWeight: STRONG }]}>{line.name}</Text>
        ) : (
          <Image source={STOP_ICONS[line.kind]} style={{ width: 24, height: 24 }} />
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.text} numberOfLines={open ? undefined : 1}>{line.towards}</Text>
        {!!detail && <Text style={styles.small} numberOfLines={open ? undefined : 1}>{detail}</Text>}
        {open && <Text style={styles.text}>{all.join('   ')}</Text>}
      </View>
      {!open && (
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.text}>{all[0]}</Text>
          <Text style={styles.small}>{all[1]}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** The next departures at a stop, or all known ones of one line. `children` are more buttons. */
export function StopPanel({ stop, lines, problem, chosen, onChoose, onClose, children }: {
  stop: MapStop;
  lines: StopLine[] | undefined;
  problem: string | undefined;
  /** The key of the line that is shown alone. */
  chosen: string | null;
  onChoose: (key: string | null) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  // Leaves room for the buttons on small phones.
  const height = Math.min(214, useWindowDimensions().height * 0.25);
  const { tall } = useSheet();
  const open = lines?.find((line) => line.key === chosen);
  return (
    <>
      <WindowTitle
        title={stop.name}
        corner={<Image source={STOP_ICONS[stop.kind]} style={{ width: 24, height: 24, marginHorizontal: 6 }} />}
        onClose={onClose}
      />
      {lines && lines.length > 0 ? (
        // The cut through the last line shows that there is more.
        <SheetScroll key={open?.key ?? ''} style={tall ? { flex: 1 } : { maxHeight: height }}>
          <View style={{ gap: 8 }}>
            {(open ? [open] : lines).map((line) => (
              <Line key={line.key} line={line} open={!!open} onPress={() => onChoose(open ? null : line.key)} />
            ))}
          </View>
        </SheetScroll>
      ) : (
        <Text style={styles.text}>{lines ? 'The timetable has no departures here. It may be closed for the season.' : (problem ?? 'Loading…')}</Text>
      )}
      <Text
        accessibilityRole="link"
        style={styles.small}
        onPress={() => attempt('Could not open the page', () => Linking.openURL(SOURCES_URL))}
      >
        Times from <Text style={[styles.small, { textDecorationLine: 'underline' }]}>Transitous and its sources</Text>
      </Text>
      <View style={styles.buttons}>
        {open && <Button title="All lines" onPress={() => onChoose(null)} />}
        {children}
      </View>
    </>
  );
}
