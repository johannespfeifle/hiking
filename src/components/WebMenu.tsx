import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname, type Href } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { colors, CONTROL, styles } from './ui';

/** Closes whatever page is open. What else the sidebar shows stays. */
export const closePages = () => router.dismissTo('/');

export function CloseButton({ onPress = closePages }: { onPress?: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onPress} style={local.close}>
      <Ionicons name="close" size={20} color={colors.text} />
    </Pressable>
  );
}

/** The title of a part of the sidebar that is not a page. */
export function SideTitle({ title, onClose }: { title: string; onClose?: () => void }) {
  return (
    <View style={local.title}>
      <Text style={[styles.heading, { flex: 1 }]}>{title}</Text>
      {onClose && <CloseButton onPress={onClose} />}
    </View>
  );
}

/** An entry of the menu that floats at the bottom left of the map. */
export function MenuItem({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      aria-pressed={active}
      onPress={onPress}
      style={({ pressed }) => [local.item, active && { backgroundColor: colors.fill }, pressed && { opacity: 0.6 }]}
    >
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

/** Opens a page. A second click closes it again. */
export function PageItem({ href, label, onOpen }: { href: Href; label: string; onOpen: () => void }) {
  const active = usePathname() === href;
  return (
    <MenuItem
      label={label}
      active={active}
      onPress={() => {
        onOpen();
        if (active) closePages();
        else router.dismissTo(href);
      }}
    />
  );
}

/** Just a circle, filled while the map follows the location. */
export function LocateButton({ active, onPress }: { active: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Locate" aria-pressed={active} onPress={onPress} style={local.close}>
      <View style={[local.circle, active && { backgroundColor: colors.text }]} />
    </Pressable>
  );
}

const local = StyleSheet.create({
  item: { height: CONTROL, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 16 },
  circle: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.text },
  title: { flexDirection: 'row', alignItems: 'center', minHeight: CONTROL, marginRight: -6 },
  close: { width: CONTROL, height: CONTROL, alignItems: 'center', justifyContent: 'center' },
});
