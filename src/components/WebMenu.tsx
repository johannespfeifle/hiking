import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname, type Href } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from './Text';
import { colors, styles, type IconName } from './ui';

const PAGES: { href: Href; icon: IconName; label: string }[] = [
  { href: '/hikes', icon: 'footsteps-outline', label: 'Hikes' },
  { href: '/places', icon: 'bookmark-outline', label: 'Places' },
  { href: '/settings', icon: 'settings-outline', label: 'Settings' },
];

/** Closes whatever page is open. What else the sidebar shows stays. */
export const closePages = () => router.dismissTo('/');

export function CloseButton({ onPress = closePages }: { onPress?: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onPress} style={local.close}>
      <Ionicons name="close" size={24} color={colors.text} />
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

export type MenuItem = { icon: IconName; label: string; active: boolean; onPress: () => void };

function Item({ icon, label, active, onPress, labels }: MenuItem & { labels: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={active}
      onPress={onPress}
      style={({ pressed }) => [
        local.item, labels && { height: 60 }, active && { backgroundColor: colors.fill, borderColor: colors.text }, pressed && { opacity: 0.6 },
      ]}
    >
      <Ionicons name={icon} size={22} color={colors.text} />
      {labels && <Text style={local.label}>{label}</Text>}
    </Pressable>
  );
}

/** The menu at the left edge of the web version: what the map can do, then the pages. */
export function WebMenu({ items, onOpenPage }: { items: MenuItem[]; onOpenPage: () => void }) {
  const { width, height } = useWindowDimensions();
  const labels = width >= 760 && height >= 480;
  const path = usePathname();
  return (
    <View role="navigation" style={[local.menu, { width: labels ? 84 : 48 }]}>
      {items.map((item) => (
        <Item key={item.label} {...item} labels={labels} />
      ))}
      <View style={local.line} />
      {PAGES.map(({ href, icon, label }) => (
        <Item
          key={label}
          icon={icon}
          label={label}
          labels={labels}
          active={path === href}
          onPress={() => {
            onOpenPage();
            // A second click closes the page again.
            if (path === href) closePages();
            else router.dismissTo(href);
          }}
        />
      ))}
    </View>
  );
}

const local = StyleSheet.create({
  menu: { backgroundColor: colors.background, borderRightWidth: 1, borderColor: colors.line },
  item: { height: 44, alignItems: 'center', justifyContent: 'center', gap: 4, borderLeftWidth: 3, borderColor: 'transparent' },
  label: { fontSize: 12, fontWeight: '700', color: colors.text, marginRight: 3 },
  line: { height: 1, backgroundColor: colors.line, marginVertical: 4 },
  title: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginRight: -8 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
