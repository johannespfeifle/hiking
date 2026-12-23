import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname, type Href } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text, TextInput } from './Text';
import { colors, styles, type IconName } from './ui';

const PAGES: { href: Href; icon: IconName; label: string }[] = [
  { href: '/hikes', icon: 'footsteps-outline', label: 'Hikes' },
  { href: '/places', icon: 'bookmark-outline', label: 'Places' },
  { href: '/settings', icon: 'settings-outline', label: 'Settings' },
];

/** Closes whatever page is open, so that the whole map shows. */
export const closePages = () => router.dismissTo('/');

/** For the header of a page that lies above the map. */
export function CloseButton() {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={closePages} style={local.close}>
      <Ionicons name="close" size={24} color={colors.text} />
    </Pressable>
  );
}

function Item({ icon, label, active, wide, onPress }: {
  icon: IconName; label: string; active: boolean; wide: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={active}
      onPress={onPress}
      style={({ pressed }) => [local.item, wide && { paddingHorizontal: 12 }, active && { backgroundColor: colors.fill }, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={20} color={colors.text} />
      {wide && <Text style={local.label}>{label}</Text>}
    </Pressable>
  );
}

export type MapAction = { icon: IconName; label: string; active: boolean; onPress: () => void };

/** Everything in one line at the bottom of the web version: pages, search and what the map can do. */
export function WebBar({ query, onQuery, onSearch, onOpenPage, actions }: {
  query: string;
  onQuery: (text: string) => void;
  onSearch: () => void;
  onOpenPage: () => void;
  actions: MapAction[];
}) {
  const wide = useWindowDimensions().width >= 900;
  const path = usePathname();
  return (
    <View role="navigation" style={local.bar}>
      {PAGES.map(({ href, icon, label }) => (
        <Item
          key={label}
          icon={icon}
          label={label}
          wide={wide}
          active={path === href}
          onPress={() => {
            onOpenPage();
            // A second click closes the page again.
            if (path === href) closePages();
            else router.dismissTo(href);
          }}
        />
      ))}
      <TextInput
        accessibilityLabel="Search the map"
        placeholder={wide ? 'Search the map' : 'Search'}
        placeholderTextColor={colors.muted}
        value={query}
        onChangeText={onQuery}
        onSubmitEditing={onSearch}
        returnKeyType="search"
        style={[styles.input, local.search]}
      />
      {actions.map((action) => (
        <Item key={action.label} {...action} wide={wide} />
      ))}
    </View>
  );
}

const local = StyleSheet.create({
  bar: {
    flexDirection: 'row', alignItems: 'center', gap: 4, height: 56, paddingHorizontal: 8,
    backgroundColor: colors.background, borderTopWidth: 1, borderColor: colors.line,
  },
  item: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minWidth: 40, height: 40, borderRadius: 10,
  },
  label: { fontSize: 15, fontWeight: '700', color: colors.text },
  search: { flex: 1, minWidth: 0, minHeight: 40, height: 40, paddingVertical: 0, marginHorizontal: 4 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
