import { useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { numbersOf, rulerFor, type Ruler } from '../lib/scale';
import { Text } from './Text';
import { styles } from './ui';

/** The longest the scale gets, in screen points, and below this it is not shown. */
const LONGEST = 320;
const SHORTEST = 60;

/** Kept outside of the map screen, so that moving the map only draws the scale again, and only if it changed. */
let view: { zoom: number; lat: number; pitch: number } | null = null;
let room = 0;
let shown: Ruler | null = null;
const watchers = new Set<() => void>();
const watch = (onChange: () => void) => {
  watchers.add(onChange);
  return () => void watchers.delete(onChange);
};

function update() {
  // A tilted map has no scale, because what is further away is smaller there.
  const next = !view || view.pitch > 1 || room < SHORTEST ? null : rulerFor(view.zoom, view.lat, Math.min(room, LONGEST));
  const isSame = next?.metres === shown?.metres && next?.steps === shown?.steps && Math.abs((next?.size ?? 0) - (shown?.size ?? 0)) * (next?.steps ?? 0) < 0.5;
  if (isSame) return;
  shown = next;
  watchers.forEach((l) => l());
}

/** Tells the scale what the map shows. */
export function setScale(zoom: number, lat: number, pitch = 0) {
  view = { zoom, lat, pitch };
  update();
}

/** How much of the map is free below the top of the scale, in screen points. */
export function setScaleRoom(points: number) {
  room = points;
  update();
}

/** How far it is on the map, as an upright ruler at its right edge. `dark` is for bright maps. */
export function Scale({ dark }: { dark: boolean }) {
  const ruler = useSyncExternalStore(watch, () => shown, () => shown);
  if (!ruler) return null;
  const [line, around] = dark ? ['#000', '#fff'] : ['#fff', '#000'];
  const numbers = numbersOf(ruler);
  const marks = numbers.map((_, i) => Math.round((numbers.length - 1 - i) * ruler.size));
  return (
    <View pointerEvents="none" accessible accessibilityLabel={`The scale is ${numbers.at(-1)} long`} style={[local.scale, { height: marks[0] + THICK }]}>
      {/* First all edges, then all lines, so that no edge covers a line. */}
      {[around, line].map((color, i) => {
        const more = i === 0 ? EDGE : 0;
        return (
          <View key={color} style={StyleSheet.absoluteFill}>
            <View style={[local.line, { backgroundColor: color, top: -more, bottom: -more, right: -more, width: THICK + 2 * more }]} />
            {marks.map((y) => (
              <View key={y} style={[local.line, { backgroundColor: color, top: y - more, height: THICK + 2 * more, right: -more, width: MARK + 2 * more }]} />
            ))}
          </View>
        );
      })}
      {numbers.map((number, i) => number !== '' && (
        <View key={number} style={[local.number, { top: marks[i] + (THICK - HIGH) / 2 }]}>
          <View>
            <View style={[local.behind, { backgroundColor: around }]} />
            <Text numberOfLines={1} style={[styles.small, local.text, { color: line }]}>{number}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const THICK = 2;
/** An edge around the lines, so that they can be seen on everything. */
const EDGE = 1;
const MARK = 9;
/** Enough for the longest number. */
const WIDE = 70;
const HIGH = 16;
const local = StyleSheet.create({
  scale: { width: 32 },
  line: { position: 'absolute' },
  /** It turns around its middle, which is at the mark. Before the turn, it reaches over the edge of the screen. */
  number: { position: 'absolute', right: MARK + 4 + (HIGH - WIDE) / 2, width: WIDE, height: HIGH, alignItems: 'center', transform: [{ rotate: '-90deg' }] },
  /** So that it can be read on houses and forests. As wide as the text. */
  behind: { ...StyleSheet.absoluteFill, opacity: 0.7, borderRadius: 4 },
  text: { lineHeight: HIGH, paddingHorizontal: 4 },
});
