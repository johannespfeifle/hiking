import { router, usePathname, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { setMap } from '../services/mapState';
import { colors, CONTROL, Icon, styles, type IconName } from './ui';

const SQUARE = Platform.OS === 'web' ? CONTROL : 38;
/** From a symbol to the edge of what can be tapped. */
const EDGE = (SQUARE - 20) / 2;

/** Closes whatever page is open. What else the sidebar shows stays. */
export const closePages = () => router.dismissTo('/');

export function CloseButton({ onPress = closePages }: { onPress?: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onPress} style={local.square}>
      <Icon name="close" size={20} color={colors.text} />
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
          <Icon name="chevron-back" size={20} color={colors.text} />
        </Pressable>
      )}
      <Text accessibilityRole="header" style={[styles.heading, { flex: 1 }]} numberOfLines={2}>{title}</Text>
      {corner}
      {onClose && <CloseButton onPress={onClose} />}
    </View>
  );
}

/** The same line for the pages. */
export function PageHeader({ options, back, navigation }: {
  options: { title?: string; headerRight?: (props: any) => ReactNode }; back?: unknown; navigation: { goBack: () => void };
}) {
  const path = usePathname();
  const close = () => {
    closePages();
    // What the page was about also leaves the map. To keep it there, make the page small.
    if (path.startsWith('/place/')) setMap({ selectedPlace: null });
    else if (path.startsWith('/route/') || path.startsWith('/hike/')) setMap({ shown: null });
  };
  return (
    <View style={[styles.window, local.header]}>
      <WindowTitle
        title={options.title ?? ''}
        onBack={back ? () => navigation.goBack() : undefined}
        corner={options.headerRight?.({})}
        onClose={close}
      />
    </View>
  );
}

/** The symbols that make a window small and large again, always next to the x. */
export const Smaller = ({ onPress }: { onPress: () => void }) => <MenuItem label="Make smaller" icon="contract-outline" onPress={onPress} />;
export const Larger = ({ onPress }: { onPress: () => void }) => <MenuItem label="Make larger" icon="expand-outline" onPress={onPress} />;

/** A window made small: one line that leaves the map free. A tap on it does the same as its first symbol or button, `children`. */
export function SmallWindow({ title, detail, onPress, onClose, children }: {
  title: string; detail?: string; onPress: () => void; onClose: () => void; children: ReactNode;
}) {
  return (
    <View role="toolbar" aria-label={title} style={local.small}>
      <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [local.summary, pressed && { opacity: 0.6 }]}>
        <Text style={styles.rowTitle} numberOfLines={2}>{title}</Text>
        {!!detail && <Text style={styles.small} numberOfLines={1}>{detail}</Text>}
      </Pressable>
      <View style={local.symbols}>{children}</View>
      <CloseButton onPress={onClose} />
    </View>
  );
}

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
      {icon && <Icon name={icon} size={20} color={colors.text} />}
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
      <Icon name={turning ? 'compass-outline' : 'locate-outline'} size={24} color={active ? colors.background : colors.text} />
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
      <View style={[local.record, !recording && { backgroundColor: colors.muted }]} />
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
  small: { flexDirection: 'row', alignItems: 'center', minHeight: CONTROL + 8, paddingLeft: 16, paddingRight: 16 - EDGE },
  symbols: { flexDirection: 'row', alignItems: 'center' },
  summary: { flex: 1, minWidth: 0, minHeight: CONTROL, justifyContent: 'center', paddingVertical: 4, paddingRight: 8 },
  header: { paddingBottom: 4, backgroundColor: colors.background },
  /** Narrower than high on the phone, so that everything fits in one line. */
  square: { width: SQUARE, height: CONTROL, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
});
