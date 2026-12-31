import { router, usePathname, type Href } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, View, type GestureResponderHandlers } from 'react-native';
import { Text } from './Text';
import { setMap } from '../services/mapState';
import { colors, CONTROL, Icon, MOUSE, onHold, styles, type IconName } from './ui';

const WEB = Platform.OS === 'web';
const SQUARE = MOUSE ? CONTROL : 38;
/** From a symbol to the edge of what can be tapped. */
const EDGE = (SQUARE - 20) / 2;

/** Closes whatever page is open. */
export const closePages = () => router.dismissTo('/');

/** The list that a page belongs to. */
function listOf(path: string): Href | null {
  const [, type, id] = path.split('/');
  if (type === 'route' || type === 'hike') return '/hikes';
  if (type === 'sync') return '/settings';
  return id || type === 'import' ? '/places' : null;
}

/** Closes a page for good: what it was about also leaves the map. To keep it there, pull the page down instead. */
function leave(path: string) {
  closePages();
  if ((listOf(path) ?? path) !== '/settings') setMap({ shown: null, selectedPlace: null });
}

export function CloseButton({ onPress = closePages }: { onPress?: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onPress} style={local.square}>
      <Icon name="close" size={20} color={colors.text} />
    </Pressable>
  );
}

export function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onPress} style={[local.square, local.back]}>
      <Icon name="chevron-back" size={20} color={colors.text} />
    </Pressable>
  );
}

/** The first line of every window. An x in the corner closes it, `corner` is for what stands before that. */
export function WindowTitle({ title, back, onBack, corner, onClose }: {
  title: string; back?: ReactNode; onBack?: () => void; corner?: ReactNode; onClose?: () => void;
}) {
  // The navigation only knows one text for the title of a page.
  const [heading, detail] = title.split('\n');
  return (
    <View style={local.title}>
      {back ?? (onBack && <BackButton onPress={onBack} />)}
      <View style={{ flex: 1 }}>
        <Text accessibilityRole="header" style={styles.title} numberOfLines={2}>{heading}</Text>
        {!!detail && <Text style={styles.small}>{detail}</Text>}
      </View>
      {/* In a box of its own, because a button alone would stand at the top of the line. */}
      {!!corner && <View>{corner}</View>}
      {onClose && <CloseButton onPress={onClose} />}
    </View>
  );
}

/** The same line for the pages. */
export function PageHeader({ options, back, navigation }: {
  options: { title?: string; headerLeft?: (props: object) => ReactNode; headerRight?: (props: { canGoBack: boolean }) => ReactNode }; back?: unknown; navigation: { goBack: () => void };
}) {
  const path = usePathname();
  const list = listOf(path);
  return (
    <View style={[styles.window, local.header]}>
      <WindowTitle
        title={options.title ?? ''}
        // While a page is edited, it leads back to reading it.
        back={options.headerLeft?.({})}
        // Always to the same list, however the page was opened.
        corner={options.headerRight?.({ canGoBack: !!list })}
        onBack={list ? () => router.dismissTo(list) : back ? () => navigation.goBack() : undefined}
        onClose={() => leave(path)}
      />
    </View>
  );
}

const SWIPE = 28; // screen points
const TAB = 72;

/** Calls `up` or `down` once per swipe, already while the finger moves. Give the result to a view. */
export function useSwipe(up?: () => void, down?: () => void) {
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
 * Lies over the title of an open window, between its symbols. On the phone it shows the grip, and a tap on it does the same as a swipe, for screen readers.
 * `button`: the title has one at its end, which must stay free.
 */
export function Handle({ tall, button, onPress, pan }: {
  tall: boolean; button?: boolean; onPress: () => void; /** For the browser, where only this part can be dragged. */ pan?: GestureResponderHandlers;
}) {
  return (
    <View {...pan} style={[local.handle, button && { right: 2 * (EDGE + SQUARE) + 90 }, WEB && ({ touchAction: 'none', userSelect: 'none', cursor: 'grab' } as object)]}>
      {!WEB && (
        <Pressable accessibilityRole="button" accessibilityLabel={tall ? 'Lower window' : 'Taller window'} onPress={onPress} style={local.grip}>
          <View style={local.pill} />
        </Pressable>
      )}
    </View>
  );
}

/** On the web, on top of every open window on a narrow screen: makes it as tall as the screen, and back. */
export const TALL_BUTTON = 24;
export function TallButton({ tall, onTall }: { tall: boolean; onTall: (tall: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tall ? 'Lower window' : 'Taller window'}
      onPress={() => onTall(!tall)}
      style={local.tab}
    >
      <Icon name={tall ? 'chevron-down' : 'chevron-up'} size={20} color={colors.text} />
    </Pressable>
  );
}

/** A window made small: one line that leaves the map free. A tap or a swipe up opens it again. `children` are more buttons. */
export function SmallWindow({ title, detail, onPress, onClose, children }: {
  title: string; detail?: string; onPress: () => void; onClose: () => void; children?: ReactNode;
}) {
  const swipe = useSwipe(onPress);
  return (
    <View role="toolbar" aria-label={title} {...swipe} style={[local.small, WEB && ({ touchAction: 'none' } as object)]}>
      <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [local.summary, pressed && { opacity: 0.6 }]}>
        <Text style={styles.title} numberOfLines={2}>{title}</Text>
        {!!detail && <Text style={styles.small} numberOfLines={1}>{detail}</Text>}
      </Pressable>
      <View style={local.symbols}>{children}</View>
      <CloseButton onPress={onClose} />
    </View>
  );
}

type ItemProps = { label: string; icon?: IconName; /** On both sides of the word. */ room?: number };

/** An entry of the menu at the bottom left of the map: an icon or a word in small letters. `text` stands next to the icon. */
export function MenuItem({ label, icon, text = icon ? undefined : label.toLowerCase(), room = 12, active, waiting, onPress }: ItemProps & {
  text?: string; active?: boolean; /** What was begun here waits behind another window. */ waiting?: string; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={waiting}
      aria-pressed={active}
      onPress={onPress}
      style={({ pressed }) => [
        text === undefined ? local.square : [local.word, { paddingHorizontal: room }],
        active && { backgroundColor: colors.fill },
        pressed && { opacity: 0.6 },
      ]}
    >
      {icon && <Icon name={icon} size={20} color={colors.text} />}
      {text !== undefined && <Text style={styles.title}>{text}</Text>}
      {waiting && <View testID="waiting" style={local.dot} />}
    </Pressable>
  );
}

/** Opens a list, and closes it again. Stays lit in everything that belongs to the list, and then leads back to it. */
export function PageItem({ href, onOpen, ...item }: ItemProps & { href: Href; onOpen: () => void }) {
  const path = usePathname();
  const open = path === href;
  return (
    <MenuItem
      {...item}
      active={open || listOf(path) === href}
      onPress={() => {
        onOpen();
        if (open) leave(path);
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
      <Icon name={turning ? 'compass-outline' : 'locate-outline'} size={MOUSE ? 20 : 24} color={active ? colors.background : colors.text} />
    </Pressable>
  );
}

/** The circle opens the buttons for the sports, and each of them starts a recording. During one, it switches between the map and the numbers, and holding it opens the buttons. */
export function RecordButton({ recording, open, busy, onPress, onSports }: {
  recording: boolean; open: boolean; busy: boolean; onPress: () => void; onSports: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={recording ? 'Recording' : 'Record'}
      accessibilityHint={recording ? 'Hold it to change the sport' : undefined}
      aria-pressed={open}
      disabled={busy}
      onPress={onPress}
      delayLongPress={350}
      {...onHold(onSports)}
      style={({ pressed }) => [local.square, open && { backgroundColor: colors.fill }, (busy || pressed) && { opacity: 0.4 }]}
    >
      <View style={[local.record, !recording && { backgroundColor: colors.muted }]} />
    </Pressable>
  );
}

const local = StyleSheet.create({
  word: { height: CONTROL, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16 },
  dot: { position: 'absolute', top: 5, right: 3, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.route },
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
    alignSelf: 'center', width: TAB, height: TALL_BUTTON, marginBottom: -12, alignItems: 'center', justifyContent: 'center', borderTopLeftRadius: 12, borderTopRightRadius: 12,
    backgroundColor: colors.background, ...(WEB && { boxShadow: '0 -2px 5px rgba(0, 0, 0, 0.15)' }),
  },
  pill: { width: 36, height: 3, borderRadius: 2, marginTop: 4, backgroundColor: colors.line },
  summary: { flex: 1, minWidth: 0, minHeight: CONTROL, justifyContent: 'center', paddingVertical: 4, paddingRight: 8 },
  header: { paddingBottom: 4, backgroundColor: colors.background },
  /** Narrower than high on the phone, so that everything fits in one line. */
  square: { width: SQUARE, height: CONTROL, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
});
