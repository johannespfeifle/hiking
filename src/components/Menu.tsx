import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { colors, CONTROL, styles, type IconName } from './ui';

const SQUARE = Platform.OS === 'web' ? CONTROL : 38;
/** From a symbol to the edge of what can be tapped. */
const EDGE = (SQUARE - 20) / 2;

/** Closes whatever page is open. What else the sidebar shows stays. */
export const closePages = () => router.dismissTo('/');

export function CloseButton({ onPress = closePages }: { onPress?: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onPress} style={local.square}>
      <Ionicons name="close" size={20} color={colors.text} />
    </Pressable>
  );
}

/** The first line of every window. An x in the corner closes it, `corner` is for symbols that make it smaller or larger. */
export function WindowTitle({ title, onBack, corner, onClose }: {
  title: string; onBack?: () => void; corner?: ReactNode; onClose?: () => void;
}) {
  return (
    <View style={local.title}>
      {onBack && (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={[local.square, local.back]}>
          <Ionicons name="chevron-back" size={20} color={colors.text} />
        </Pressable>
      )}
      <Text accessibilityRole="header" style={[styles.heading, { flex: 1 }]} numberOfLines={2}>{title}</Text>
      {corner}
      {onClose && <CloseButton onPress={onClose} />}
    </View>
  );
}

/** The same line for the pages. */
export const PageHeader = ({ options, back, navigation }: {
  options: { title?: string }; back?: unknown; navigation: { goBack: () => void };
}) => (
  <View style={[styles.window, local.header]}>
    <WindowTitle title={options.title ?? ''} onBack={back ? () => navigation.goBack() : undefined} onClose={closePages} />
  </View>
);

type ItemProps = { label: string; icon?: IconName; /** Less room around the word, for narrow screens. */ tight?: boolean };

/** An entry of the menu that floats at the bottom left of the map: an icon or a word. `text` stands next to the icon. */
export function MenuItem({ label, icon, text = icon ? undefined : label, tight, active, onPress }: ItemProps & {
  text?: string; active?: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={active}
      onPress={onPress}
      style={({ pressed }) => [
        text === undefined ? local.square : [local.word, { paddingHorizontal: tight ? 7 : 12 }],
        active && { backgroundColor: colors.fill },
        pressed && { opacity: 0.6 },
      ]}
    >
      {icon && <Ionicons name={icon} size={20} color={colors.text} />}
      {text !== undefined && <Text style={styles.text}>{text}</Text>}
    </Pressable>
  );
}

/** Opens a page. A second click closes it again. */
export function PageItem({ href, onOpen, ...item }: ItemProps & { href: Href; onOpen: () => void }) {
  const active = usePathname() === href;
  return (
    <MenuItem
      {...item}
      active={active}
      onPress={() => {
        onOpen();
        if (active) closePages();
        else router.dismissTo(href);
      }}
    />
  );
}

type LocateProps = { active: boolean; found: boolean; onPress: () => void };

/** Just a circle, filled while the map follows the location, and gray until that is found. */
export function LocateButton({ active, found, onPress }: LocateProps) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Locate" aria-pressed={active} onPress={onPress} style={local.square}>
      <View style={[local.circle, active && { backgroundColor: found ? colors.text : colors.muted }]} />
    </Pressable>
  );
}

/** The same on the phone, where it floats at the top right of the map. A compass while the map turns with the phone. */
export function PositionButton({ active, found, turning, onPress }: LocateProps & { turning: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="My position"
      aria-pressed={active}
      onPress={onPress}
      style={[styles.card, local.round, active && { backgroundColor: found ? colors.text : colors.muted }]}
    >
      <Ionicons name={turning ? 'compass-outline' : 'locate-outline'} size={24} color={active ? colors.background : colors.text} />
    </Pressable>
  );
}

/** The red circle starts a recording. During one, it opens and closes the window with everything about it. */
export function RecordButton({ recording, open, busy, onPress }: { recording: boolean; open: boolean; busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={recording ? 'Recording' : 'Record'}
      aria-pressed={open}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [local.square, open && { backgroundColor: colors.fill }, (busy || pressed) && { opacity: 0.4 }]}
    >
      <View style={local.record} />
    </Pressable>
  );
}

const local = StyleSheet.create({
  word: { height: CONTROL, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16 },
  record: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgb(255, 0, 0)' },
  round: { width: CONTROL, height: CONTROL, borderRadius: CONTROL / 2, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.text },
  /** The symbols end where the text below does. */
  title: { flexDirection: 'row', alignItems: 'center', minHeight: CONTROL, marginRight: -EDGE },
  back: { marginLeft: -EDGE },
  header: { paddingBottom: 4, backgroundColor: colors.background },
  /** Narrower than high on the phone, so that everything fits in one line. */
  square: { width: SQUARE, height: CONTROL, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
});
