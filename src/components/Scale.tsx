import { useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { scaleFor, scaleText } from '../lib/scale';
import { Text } from './Text';
import { styles } from './ui';

/** The longest the scale gets, in screen points. */
const ROOM = 90;

/** Kept outside of the map screen, so that moving the map only draws the scale again, and only if it changed. */
let shown: ReturnType<typeof scaleFor> | null = null;
const watchers = new Set<() => void>();
const watch = (onChange: () => void) => {
  watchers.add(onChange);
  return () => void watchers.delete(onChange);
};

/** Tells the scale what the map shows. A tilted map has no scale, because what is further away is smaller there. */
export function setScale(zoom: number, lat: number, pitch = 0) {
  const next = pitch > 1 ? null : scaleFor(zoom, lat, ROOM);
  if (next?.metres === shown?.metres && next?.size === shown?.size) return;
  shown = next;
  watchers.forEach((l) => l());
}

/** How far it is on the map, as an upright line at its right edge. `dark` is for bright maps. */
export function Scale({ dark }: { dark: boolean }) {
  const scale = useSyncExternalStore(watch, () => shown, () => shown);
  if (!scale) return null;
  const [line, around] = dark ? ['#000', '#fff'] : ['#fff', '#000'];
  const text = scaleText(scale.metres);
  return (
    <View pointerEvents="none" accessible accessibilityLabel={`The line of the scale is ${text} long`} style={local.scale}>
      <Text numberOfLines={1} style={[styles.small, local.text, { color: line, textShadowColor: around }]}>{text}</Text>
      <View style={[local.around, { height: scale.size + 2, borderColor: around }]}>
        <View style={[local.line, { borderColor: line }]} />
      </View>
    </View>
  );
}

const local = StyleSheet.create({
  scale: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5, minWidth: 80 },
  text: { flexShrink: 0, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 3 },
  /** An edge around the line, so that it can be seen on everything. */
  around: { width: 10, borderRightWidth: 4, borderTopWidth: 4, borderBottomWidth: 4 },
  line: { position: 'absolute', top: -3, right: -3, bottom: -3, left: 1, borderRightWidth: 2, borderTopWidth: 2, borderBottomWidth: 2 },
});
