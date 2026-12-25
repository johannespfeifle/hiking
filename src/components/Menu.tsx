import { router, usePathname, type Href } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LayoutAnimation, PanResponder, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { setMap } from '../services/mapState';
import { colors, CONTROL, Icon, styles, type IconName } from './ui';

const WEB = Platform.OS === 'web';
const SQUARE = WEB ? CONTROL : 38;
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

const SWIPE = 28; // screen points
const TAB = 72;

/** Calls `up` or `down` once per swipe, already while the finger moves. Give the result to a view. */
function useSwipe(up?: () => void, down?: () => void) {
  const act = useRef({ up, down });
  useEffect(() => {
    act.current = { up, down };
  });
  // Read while a finger moves, not while drawing. Must stay the same during a swipe.
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() => {
    let done = false;
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => {
        done = false;
      },
      onPanResponderMove: (_, g) => {
        if (done || Math.abs(g.dy) < SWIPE) return;
        done = true;
        (g.dy < 0 ? act.current.up : act.current.down)?.();
      },
    });
  });
  return responder.panHandlers;
}

/**
 * Lies over the title of an open window, between its symbols. A swipe up makes the window as tall as the screen, one down lower again
 * and then small. A tap on the handle does the same, for screen readers. The web version has a button instead, see TallButton.
 */
export function Handle({ tall, onTall, onSmaller }: {
  tall: boolean; onTall: (tall: boolean) => void; onSmaller: () => void;
}) {
  const change = (to: boolean) => {
    if (!WEB) LayoutAnimation.configureNext(LayoutAnimation.create(180, 'easeInEaseOut', 'opacity'));
    onTall(to);
  };
  const swipe = useSwipe(() => change(true), () => (tall ? change(false) : onSmaller()));
  return (
    <View {...swipe} style={[local.handle, WEB && ({ touchAction: 'none', userSelect: 'none' } as object)]}>
      {!WEB && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tall ? 'Lower window' : 'Taller window'}
          onPress={() => change(!tall)}
          style={local.grip}
        >
          <View style={local.pill} />
        </Pressable>
      )}
    </View>
  );
}

/** On the web, on top of every open window: makes it as tall as the screen, and back. */
export const TALL_BUTTON = 24;
export function TallButton({ tall, onTall, middle }: { tall: boolean; onTall: (tall: boolean) => void; /** Of the window, from the left. */ middle?: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tall ? 'Lower window' : 'Taller window'}
      onPress={() => onTall(!tall)}
      style={[local.tab, middle === undefined ? { alignSelf: 'center' } : { marginLeft: middle - TAB / 2 }]}
    >
      <Icon name={tall ? 'chevron-down' : 'chevron-up'} size={20} color={colors.text} />
    </Pressable>
  );
}

/** A window made small: one line that leaves the map free. A tap on it does the same as its first symbol or button, `children`. */
export function SmallWindow({ title, detail, onPress, onClose, children }: {
  title: string; detail?: string; onPress: () => void; onClose: () => void; children: ReactNode;
}) {
  const swipe = useSwipe(onPress);
  return (
    <View role="toolbar" aria-label={title} {...swipe} style={[local.small, WEB && ({ touchAction: 'none' } as object)]}>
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

/** An entry of the menu that floats at the bottom left of the map: an icon or a word in small letters. `text` stands next to the icon. */
export function MenuItem({ label, icon, text = icon ? undefined : label.toLowerCase(), tight, active, onPress }: ItemProps & {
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

/** At the top right of the map. Filled while the map follows the location, and gray until that is found. A compass while the map turns with the phone. */
export function PositionButton({ active, found, turning, onPress }: { active: boolean; found: boolean; turning: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="My position"
      aria-pressed={active}
      onPress={onPress}
      style={[styles.round, active && { backgroundColor: found ? colors.text : colors.muted }]}
    >
      <Icon name={turning ? 'compass-outline' : 'locate-outline'} size={WEB ? 20 : 24} color={active ? colors.background : colors.text} />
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
  /** The symbols end where the text below does. */
  title: { flexDirection: 'row', alignItems: 'center', minHeight: CONTROL, marginRight: -EDGE },
  back: { marginLeft: -EDGE },
  small: { flexDirection: 'row', alignItems: 'center', minHeight: CONTROL + 8, paddingLeft: 16, paddingRight: 16 - EDGE },
  symbols: { flexDirection: 'row', alignItems: 'center' },
  /** Leaves out the symbols at both ends of the title. */
  handle: { position: 'absolute', top: 0, left: EDGE + SQUARE, right: 2 * (EDGE + SQUARE), height: CONTROL + 8, alignItems: 'center' },
  grip: { width: '100%', height: '100%', alignItems: 'center' },
  /** Sits on the edge of the window below, without the space that is usually between two things. */
  tab: {
    width: TAB, height: TALL_BUTTON, marginBottom: -12, alignItems: 'center', justifyContent: 'center', borderTopLeftRadius: 12, borderTopRightRadius: 12,
    backgroundColor: colors.background, ...(WEB && { boxShadow: '0 -2px 5px rgba(0, 0, 0, 0.15)' }),
  },
  pill: { width: 36, height: 3, borderRadius: 2, marginTop: 4, backgroundColor: colors.line },
  summary: { flex: 1, minWidth: 0, minHeight: CONTROL, justifyContent: 'center', paddingVertical: 4, paddingRight: 8 },
  header: { paddingBottom: 4, backgroundColor: colors.background },
  /** Narrower than high on the phone, so that everything fits in one line. */
  square: { width: SQUARE, height: CONTROL, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
});
