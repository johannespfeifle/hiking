import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Switch, View, type AccessibilityActionEvent, type TextInputProps } from 'react-native';
import { Alert } from './alert';
import { GEORGIA, LIGHT, Text, TextInput } from './Text';

const WEB = Platform.OS === 'web';
/** The main way to point at things is not a finger. */
const MOUSE = WEB && typeof matchMedia === 'function' && matchMedia('(hover: hover)').matches;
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
  onPressIn?: () => void;
  disabled?: boolean;
  onPress: () => void;
};

/** A word. Symbols are only in the menu and in the first line of a window. There is one filled button per window at most. */
export function Button({ title, kind = 'plain', large, disabled, onPress, onPressIn }: ButtonProps) {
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
        kind === 'primary' && { backgroundColor: colors.text },
        (pressed || disabled) && { opacity: 0.5 },
      ]}
    >
      <Text style={[large ? styles.text : styles.buttonText, kind === 'primary' && { color: colors.background }]}>{title}</Text>
    </Pressable>
  );
}

/** Several views in the same place. The open one is marked like the open window in the menu. `children` stand at the end of the line. */
export function Tabs<K extends string>({ titles, open, onOpen, children }: {
  titles: Record<K, string>; open: K; onOpen: (key: K) => void; children?: ReactNode;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
      {(Object.keys(titles) as K[]).map((key) => (
        <Pressable
          key={key}
          accessibilityRole="tab"
          aria-selected={key === open}
          onPress={() => onOpen(key)}
          hitSlop={REACH}
          style={[styles.button, key !== open && { backgroundColor: 'transparent' }]}
        >
          <Text style={[styles.buttonText, key !== open && { color: colors.muted }]}>{titles[key]}</Text>
        </Pressable>
      ))}
      <View style={{ flex: 1 }} />
      {children}
    </View>
  );
}

/** A part of a page. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6, marginTop: 6 }}>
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
 * Opens a page. In lists, where every row does, `on` marks the one on the map and there are no arrows. With `chosen`, a tap ticks it instead. Who holds
 * a row with a `menu` sees its buttons at the end of it, and a tap puts them away again. Nothing moves for them, because the finger is still there.
 * With a mouse, there are also three dots for that.
 */
export function Row({ title, detail, last, on, chosen, menu, onPress }: {
  title: string; detail?: string; last?: boolean; on?: boolean; chosen?: boolean; menu?: RowMenu; onPress: () => void;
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
      style={({ pressed }) => [styles.row, last && { borderBottomWidth: 0 }, on && local.on, WEB && !!menu && local.held, pressed && { opacity: 0.6 }]}
    >
      {ticks && <Icon name={chosen ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={chosen ? colors.text : colors.muted} />}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.text} numberOfLines={1}>{title}</Text>
        {!!detail && <Text style={styles.rowDetail} numberOfLines={2}>{detail}</Text>}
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
            <View style={styles.buttons}>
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

// Browsers use a green knob unless told otherwise, through a property the phone does not have.
const WEB_KNOB = WEB ? { activeThumbColor: '#fff' } : {};

export function OnOff({ label, value, onChange }: { label: string; value: boolean; onChange: (on: boolean) => void }) {
  return (
    <Switch
      accessibilityLabel={label}
      value={value}
      trackColor={{ true: colors.muted, false: colors.line }}
      thumbColor="#fff"
      style={{ alignSelf: 'center' }} // Otherwise the phone puts it at the top of its line.
      onValueChange={onChange}
      {...WEB_KNOB}
    />
  );
}

export function Toggle({ label, detail, value, onChange }: {
  label: string; detail?: string; value: boolean; onChange: (on: boolean) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={styles.text}>{label}</Text>
        {!!detail && <Text style={styles.small}>{detail}</Text>}
      </View>
      <OnOff label={label} value={value} onChange={onChange} />
    </View>
  );
}

/** Turns something on or off, or chooses one of several. A ring marks what is chosen, in `color` if it has its own. */
export function Chip({ title, role, on, color = colors.text, onPress }: {
  title: string; role: 'switch' | 'radio'; on: boolean; color?: string; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={role}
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
export const CONTROL = WEB ? 33 : 44;
/** Buttons are lower. On the phone, a tap right above or below them still counts. */
const BUTTON = WEB ? 28 : 34;
const REACH = WEB ? undefined : { top: 4, bottom: 4 };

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

const local = StyleSheet.create({
  on: { backgroundColor: colors.fill },
  /** Otherwise, holding a row would mark its text. */
  held: { userSelect: 'none', WebkitTouchCallout: 'none' } as object,
  /** Covers the end of the text. */
  menu: {
    position: 'absolute', right: 6, top: 4, bottom: 4, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6, borderRadius: 20,
    backgroundColor: colors.background,
  },
  dots: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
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
  content: { padding: 16, paddingTop: 6, gap: 14, width: '100%', maxWidth: 720, alignSelf: 'center' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  button: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', minHeight: BUTTON,
    paddingHorizontal: 10, borderRadius: 99, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: colors.fill,
  },
  buttonText: { ...small, color: colors.text },
  strong,
  input: {
    minHeight: CONTROL, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.background,
    paddingHorizontal: 12, paddingVertical: WEB ? 5 : 10, fontSize: text.fontSize, color: colors.text,
  },
  stats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  value: { ...(WEB ? strong : big), fontVariant: ['tabular-nums'] },
  statLabel: small,
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: WEB ? 48 : 56, paddingHorizontal: 16, paddingVertical: 7,
    backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  rowDetail: small,
  text,
  small,
  big,
  title,
  heading,
});
