import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Switch, View, type AccessibilityActionEvent, type TextInputProps } from 'react-native';
import { Alert } from './alert';
import { GEORGIA, LIGHT, Text, TextInput } from './Text';

const WEB = Platform.OS === 'web';
/** The main way to point at things is not a finger. */
export const MOUSE = WEB && typeof matchMedia === 'function' && matchMedia('(hover: hover)').matches;
/** The web version takes the colors from index.html, where they follow the bright or dark mode. */
const themed = (name: string, color: string) => (WEB ? `var(--${name})` : color);

/** True black throughout, because black pixels are switched off on OLED screens. */
export const colors = {
  background: themed('background', '#000000'),
  text: themed('text', '#ececec'),
  muted: themed('muted', '#9b9b9b'),
  line: themed('line', '#333333'),
  /** Filled buttons, switches and areas. */
  fill: themed('fill', '#2c2c2c'),
  /** What is chosen in a filled bar. */
  chosen: themed('chosen', '#4a4a4a'),
  /** A switch that is off. */
  off: themed('off', '#4a4a4a'),
  /** The line of the recording, which is one piece with the menu below it. Its red is easier to read than the one of the button. */
  raised: themed('raised', '#1f1f1f'),
  record: themed('record', '#ff453a'),
  /** Only on the map, to tell a route from a walked track. */
  route: '#4d94ff',
  routeAlternate: '#b8d4ff',
  track: '#ff6b3d',
  /** Unlike anything printed on the maps, so that the dots stand out. */
  article: '#c58aff',
};

/** The route on the map and its legend. Also told apart by people who see colors differently. */
export const groundColors = { path: colors.route, gravel: '#ffc53d', paved: '#a3a9b1', unknown: '#ff7ab8' };

type IconProps = ComponentProps<typeof Ionicons>;
export type IconName = IconProps['name'];

/** A symbol. It is hidden from screen readers, which would read it as a part of the words next to it. */
export const Icon = (props: IconProps) => (
  <View aria-hidden>
    <Ionicons {...props} />
  </View>
);

type ButtonProps = {
  title: string;
  kind?: 'primary' | 'plain';
  /** For what is tapped while walking. */
  large?: boolean;
  /** The main step otherwise takes the room that is left, on the phone also that of a name beside it. */
  tight?: boolean;
  onPressIn?: () => void;
  disabled?: boolean;
  onPress: () => void;
};

/**
 * A word. Symbols are only in the menu and in the first line of a window. There is one filled button per window at most, for the main step. It is as
 * wide as its line allows.
 */
export function Button({ title, kind = 'plain', large, tight, disabled, onPress, onPressIn }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      onPressIn={onPressIn}
      hitSlop={REACH}
      style={({ pressed }) => [
        styles.button,
        large && { flex: 1, minHeight: CONTROL },
        kind === 'primary' && local.main,
        kind === 'primary' && !tight && { flexGrow: 1 },
        (pressed || disabled) && { opacity: 0.5 },
      ]}
    >
      <Text style={[large ? styles.text : styles.buttonText, kind === 'primary' && { color: colors.background }]}>{title}</Text>
    </Pressable>
  );
}

/** One of a few that all fit in one bar. With `tabs`, each one is a view in the same place. With `wide`, they share the whole width. */
export function Choice<K extends string>({ titles, value, onChange, tabs, wide }: {
  titles: Record<K, string>; value: K; onChange: (key: K) => void; tabs?: boolean; wide?: boolean;
}) {
  return (
    <View role={tabs ? 'tablist' : 'radiogroup'} style={[local.bar, wide && { alignSelf: 'stretch' }]}>
      {(Object.keys(titles) as K[]).map((key) => (
        <Pressable
          key={key}
          accessibilityRole={tabs ? 'tab' : 'radio'}
          {...(tabs ? { 'aria-selected': key === value } : { 'aria-checked': key === value })}
          onPress={() => onChange(key)}
          hitSlop={REACH}
          style={({ pressed }) => [local.part, wide && { flex: 1 }, key === value && { backgroundColor: colors.chosen }, pressed && { opacity: 0.6 }]}
        >
          <Text numberOfLines={1} style={[styles.buttonText, key !== value && { color: colors.muted }]}>{titles[key]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A part of a page. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6, marginTop: 2 }}>
      <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
      {children}
    </View>
  );
}

/** Long text that is rarely read. */
export function More({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 4 }}>
      <Pressable
        accessibilityRole="button"
        aria-expanded={open}
        onPress={() => setOpen(!open)}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: CONTROL }}
      >
        <Text style={styles.heading}>{title}</Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
      </Pressable>
      {open && children}
    </View>
  );
}

/** `plain` shows the label inside the empty field instead of above it. */
export function Field({ label, plain, ...props }: TextInputProps & { label: string; plain?: boolean }) {
  return (
    <View style={{ gap: 6 }}>
      {!plain && <Text style={styles.heading}>{label}</Text>}
      <TextInput
        accessibilityLabel={label}
        placeholder={plain ? label : undefined}
        placeholderTextColor={colors.muted}
        keyboardAppearance="dark"
        {...props}
        style={[styles.input, props.multiline && { minHeight: 66, textAlignVertical: 'top' }]}
      />
    </View>
  );
}

/** Numbers in even columns, so that up to four fit in one row. */
export function Stats({ items }: { items: [label: string, value: string][] }) {
  const width = items.length === 4 ? '25%' : '33%';
  return (
    <View style={styles.stats}>
      {items.map(([label, value]) => (
        <View key={label} style={{ width, paddingRight: 4 }}>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
          <Text style={styles.statLabel}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

type Action = { title: string; onPress: () => void };
type RowMenu = { open: boolean; setOpen: (open: boolean) => void; actions: Action[] };

/** In a list, one entry at a time shows what can be done with it. Give each row its part of `menuOf`, and `opened` to the list, so that it draws again. */
export function useRowMenu() {
  const [opened, setOpened] = useState<string | null>(null);
  const menuOf = (id: string, actions: Action[]): RowMenu => ({
    open: opened === id,
    setOpen: (open) => setOpened(open ? id : null),
    actions: actions.map(({ title, onPress }) => ({ title, onPress: () => (setOpened(null), onPress()) })),
  });
  return { opened, menuOf };
}

/** Holding does something, and on a computer the right mouse button does the same. */
export const onHold = (act: () => void) => ({
  onLongPress: act,
  ...(WEB && {
    onContextMenu: (e: { preventDefault: () => void }) => {
      e.preventDefault();
      act();
    },
  }),
});

/**
 * Opens a page. In lists, where every row does, `on` marks the one on the map and there are no arrows. `picture` stands at the end of its second line,
 * so that the title has the whole first one. With `chosen`, a tap ticks it instead. Who holds
 * a row with a `menu` sees its buttons at the end of it, and a tap puts them away again. Nothing moves for them, because the finger is still there.
 * With a mouse, there are also three dots for that.
 */
export function Row({ title, detail, picture, photo, last, on, chosen, menu, onPress }: {
  title: string; detail?: string; /** At the end of the detail. */ picture?: ReactNode; /** In front of both. */ photo?: ReactNode; last?: boolean; on?: boolean; chosen?: boolean; menu?: RowMenu; onPress: () => void;
}) {
  const ticks = chosen !== undefined;
  /** The mouse is here, or the keyboard. A finger is never. */
  const [near, setNear] = useState(false);
  /** Until then, a tap on the buttons is only the end of the one that opened them. Browsers give it to what is below the finger by now. */
  const lifted = useRef(0);
  const row = (
    <Pressable
      accessibilityRole={ticks ? 'checkbox' : 'button'}
      aria-pressed={ticks ? undefined : on}
      aria-checked={chosen}
      onPress={() => (menu?.open ? menu.setOpen(false) : onPress())}
      {...(menu && onHold(() => menu.setOpen(true)))}
      onPressIn={() => (lifted.current = Infinity)}
      onPressOut={() => (lifted.current = Date.now() + 100)}
      {...(!WEB && menu && {
        accessibilityActions: menu.actions.map((a) => ({ name: a.title, label: a.title })),
        onAccessibilityAction: (e: AccessibilityActionEvent) => menu.actions.find((a) => a.title === e.nativeEvent.actionName)?.onPress(),
      })}
      style={({ pressed }) => [styles.row, last && { borderBottomWidth: 0 }, !!photo && local.withPhoto, on && local.on, WEB && !!menu && local.held, pressed && { opacity: 0.6 }]}
    >
      {ticks && <Icon name={chosen ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={chosen ? colors.text : colors.muted} />}
      {photo}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.item} numberOfLines={1}>{title}</Text>
        {picture ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={[styles.rowDetail, { flex: 1 }]} numberOfLines={2}>{detail}</Text>
            {picture}
          </View>
        ) : !!detail && <Text style={styles.rowDetail} numberOfLines={photo ? 1 : 2}>{detail}</Text>}
      </View>
      {on === undefined && !ticks && <Icon name="chevron-forward" size={18} color={colors.muted} />}
    </Pressable>
  );
  if (!menu) return row;
  const mouse = WEB && {
    onPointerEnter: (e: { nativeEvent: { pointerType?: string } }) => setNear(e.nativeEvent.pointerType === 'mouse'),
    onPointerLeave: () => setNear(false),
  };
  return (
    <View {...mouse}>
      {row}
      {(WEB || menu.open) && (
        <View style={[local.menu, WEB && !near && !menu.open && local.unseen]}>
          {menu.open && (
            <View style={local.actions}>
              {menu.actions.map((a) => (
                <Button key={a.title} title={a.title} onPressIn={() => (lifted.current = 0)} onPress={() => Date.now() > lifted.current && a.onPress()} />
              ))}
            </View>
          )}
          {WEB && (MOUSE || !menu.open) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${menu.actions.map((a) => a.title).join(' or ')}: ${title}`}
              aria-expanded={menu.open}
              onFocus={() => setNear(true)}
              onBlur={() => setNear(false)}
              onPress={() => menu.setOpen(!menu.open)}
              style={local.dots}
            >
              <Icon name="ellipsis-horizontal" size={18} color={colors.text} />
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

export function Empty({ title, text }: { title: string; text: string }) {
  return (
    <View style={{ padding: 24, gap: 4 }}>
      <Text style={[styles.title, { textAlign: 'center' }]}>{title}</Text>
      <Text style={[styles.rowDetail, { textAlign: 'center' }]}>{text}</Text>
    </View>
  );
}

/** Turns something on or off. The phone has its own. */
/** A switch that reads out what it is for, so hide the words next to it from screen readers. */
export function OnOff({ label, detail, value, onChange }: { label: string; detail?: string; value: boolean; onChange: (on: boolean) => void }) {
  if (WEB) {
    return (
      <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityHint={detail} aria-checked={value} onPress={() => onChange(!value)} style={[local.track, value && local.trackOn]}>
        <View style={local.knob} />
      </Pressable>
    );
  }
  return (
    <Switch
      accessibilityLabel={label}
      accessibilityHint={detail}
      value={value}
      trackColor={{ true: colors.route, false: colors.off }}
      thumbColor="#fff"
      style={{ alignSelf: 'center' }} // Otherwise the phone puts it at the top of its line.
      onValueChange={onChange}
    />
  );
}

/** A line with a switch at its end, below a fine line. */
export function Toggle({ label, detail, value, onChange }: {
  label: string; detail?: string; value: boolean; onChange: (on: boolean) => void;
}) {
  return (
    <View style={styles.line}>
      <View aria-hidden style={{ flex: 1 }}>
        <Text style={styles.item}>{label}</Text>
        {!!detail && <Text style={styles.small}>{detail}</Text>}
      </View>
      <OnOff label={label} detail={detail} value={value} onChange={onChange} />
    </View>
  );
}

/** One of more than fit in a bar, see Choice. A ring marks what is chosen, in its own color. */
export function Chip({ title, on, color, onPress }: { title: string; on: boolean; color: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={on}
      onPress={onPress}
      hitSlop={REACH}
      style={({ pressed }) => [styles.button, on && { borderColor: color }, pressed && { opacity: 0.5 }]}
    >
      <Text style={[styles.buttonText, !on && { color: colors.muted }]}>{title}</Text>
    </Pressable>
  );
}

/** Runs an action and shows its error, if any, to the person. */
export async function attempt(title: string, action: () => unknown) {
  try {
    await action();
  } catch (e) {
    Alert.alert(title, e instanceof Error ? e.message : String(e));
  }
}

export function confirmDelete(what: string, onConfirm: () => void) {
  Alert.alert(`Delete ${what}?`, 'This cannot be undone.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: onConfirm },
  ]);
}

/** The height of the menu, of fields and of lines that can be tapped. */
export const CONTROL = MOUSE ? 33 : 44;
/** Buttons are a bit lower. On the phone, a tap right above or below them still counts. */
const BUTTON = MOUSE ? 30 : 40;
const REACH = WEB ? undefined : { top: 2, bottom: 2 };
/** Between a filled bar and what is chosen in it. */
const RIM = 3;

/** Of titles and numbers. Nothing is bold for now: with '700' here they all are again. */
export const STRONG = LIGHT;
/**
 * There are only these kinds of text, and no other font sizes: titles of windows, titles of their parts, numbers during a hike, what one
 * reads, and small gray details, which can be skipped. Titles are in the font of the menu.
 */
const big = { fontSize: 20, lineHeight: 26, fontWeight: STRONG, color: colors.text } as const;
const text = { fontSize: 16, lineHeight: 22, color: colors.text } as const;
const strong = { ...text, fontWeight: STRONG } as const;
const small = { fontSize: 13, lineHeight: 18, color: colors.muted } as const;
const title = { ...strong, fontFamily: GEORGIA } as const;
const heading = { ...small, fontFamily: GEORGIA, fontWeight: STRONG, color: colors.text } as const;

/** The height of a switch in the browser. */
const TRACK = MOUSE ? 22 : 28;

const local = StyleSheet.create({
  on: { backgroundColor: colors.fill },
  withPhoto: { minHeight: 0, paddingVertical: 5, borderBottomWidth: 0 },
  /** Otherwise, holding a row would mark its text. */
  held: { userSelect: 'none', WebkitTouchCallout: 'none' } as object,
  /** Covers the end of the text. */
  menu: {
    position: 'absolute', right: 6, top: 4, bottom: 4, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6, borderRadius: 20,
    backgroundColor: colors.background,
  },
  /** Never in two lines. The box is as wide as they are, and on some phones that is rounded down. */
  actions: { flexDirection: 'row', flexShrink: 0, gap: 8 },
  dots: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  /** The main step. */
  main: { backgroundColor: colors.text },
  bar: { flexDirection: 'row', alignSelf: 'flex-start', maxWidth: '100%', padding: RIM, borderRadius: 11, backgroundColor: colors.fill },
  part: { flexShrink: 1, minHeight: BUTTON - 2 * RIM, paddingHorizontal: 13, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  track: { width: TRACK * 1.7, height: TRACK, padding: 3, borderRadius: TRACK / 2, backgroundColor: colors.off },
  trackOn: { backgroundColor: colors.route, alignItems: 'flex-end' },
  knob: { width: TRACK - 6, height: TRACK - 6, borderRadius: TRACK / 2, backgroundColor: '#fff' },
  /** The keyboard still finds it. A finger must not hit what it does not see. */
  unseen: { opacity: 0, pointerEvents: 'none' },
});

/** From this width on, windows stand beside the map instead of covering it. */
export const WIDE = 560;

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  /** What lies over the map. Shadows would cost the phone work. */
  card: { borderRadius: 20, overflow: 'hidden', backgroundColor: colors.background, ...(WEB && { boxShadow: '0 1px 8px rgba(0, 0, 0, 0.3)' }) },
  /** A button on the map. */
  round: {
    width: CONTROL, height: CONTROL, borderRadius: CONTROL / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    backgroundColor: colors.background, ...(WEB && { boxShadow: '0 1px 8px rgba(0, 0, 0, 0.3)' }),
  },
  /** Every window: a title with symbols in the corner, what it is about, and buttons at the bottom. */
  window: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 16, gap: 10 },
  // The width only matters on large screens.
  content: { padding: 16, paddingTop: 0, gap: 14, width: '100%', maxWidth: 720, alignSelf: 'center' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  /** Buttons that stay in view while the rest of the window scrolls. */
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  /** One of several lines with something to do. */
  line: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: CONTROL, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  button: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', minHeight: BUTTON,
    paddingHorizontal: MOUSE ? 12 : 15, borderRadius: 99, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: colors.fill,
  },
  buttonText: { ...small, color: colors.text },
  strong,
  input: {
    minHeight: CONTROL, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.background,
    paddingHorizontal: 12, paddingVertical: MOUSE ? 5 : 10, fontSize: text.fontSize, color: colors.text,
  },
  stats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  value: { ...(MOUSE ? strong : big), fontVariant: ['tabular-nums'] },
  statLabel: small,
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: MOUSE ? 48 : 56, paddingHorizontal: 16, paddingVertical: 7,
    backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  rowDetail: small,
  /** The name of a line in a list. Helvetica looks larger than the Georgia of the titles, so in the same size it would stand out more than they do. */
  item: { ...small, color: colors.text },
  text,
  small,
  big,
  title,
  heading,
});
