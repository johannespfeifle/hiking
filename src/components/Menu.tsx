import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { colors, CONTROL, styles, type IconName } from './ui';

/** Closes whatever page is open. What else the sidebar shows stays. */
export const closePages = () => router.dismissTo('/');

export function CloseButton({ onPress = closePages }: { onPress?: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onPress} style={local.square}>
      <Ionicons name="close" size={20} color={colors.text} />
    </Pressable>
  );
}

/** The title of a part of the sidebar that is not a page. */
export function SideTitle({ title, onClose, corner }: { title: string; onClose?: () => void; corner?: ReactNode }) {
  return (
    <View style={local.title}>
      <Text style={[styles.heading, { flex: 1 }]}>{title}</Text>
      {corner}
      {onClose && <CloseButton onPress={onClose} />}
    </View>
  );
}

type ItemProps = { label: string; icon?: IconName; small?: boolean };

/** An entry of the menu that floats at the bottom left of the map: an icon or a word. `text` stands next to the icon. */
export function MenuItem({ label, icon, text = icon ? undefined : label, small, active, onPress }: ItemProps & {
  text?: string; active?: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={active}
      onPress={onPress}
      style={({ pressed }) => [
        text === undefined ? local.square : [local.word, { paddingHorizontal: small ? 7 : 12 }],
        active && { backgroundColor: colors.fill },
        pressed && { opacity: 0.6 },
      ]}
    >
      {icon && <Ionicons name={icon} size={20} color={colors.text} />}
      {text !== undefined && <Text style={[styles.text, small && { fontSize: 13 }]}>{text}</Text>}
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

/** Just a circle, filled while the map follows the location, and gray until that is found. A compass while the map turns. */
export function LocateButton({ active, found, turning, onPress }: { active: boolean; found: boolean; turning: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Locate" aria-pressed={active} onPress={onPress} style={local.square}>
      {turning ? (
        <Ionicons name="compass" size={26} color={colors.text} />
      ) : (
        <View style={[local.circle, active && { backgroundColor: found ? colors.text : colors.muted }]} />
      )}
    </Pressable>
  );
}

const local = StyleSheet.create({
  word: { height: CONTROL, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16 },
  circle: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.text },
  title: { flexDirection: 'row', alignItems: 'center', minHeight: CONTROL, marginRight: -6 },
  /** Narrower than high on the phone, so that everything fits in one line. */
  square: { width: Platform.OS === 'web' ? CONTROL : 38, height: CONTROL, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
});
