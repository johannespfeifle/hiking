import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Switch, View, type TextInputProps } from 'react-native';
import { Alert } from './alert';
import { Text, TextInput } from './Text';

const WEB = Platform.OS === 'web';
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
  /** Only on the map, to tell a route from a walked track. */
  route: '#4d94ff',
  routeAlternate: '#b8d4ff',
  track: '#ff6b3d',
  /** Unlike anything printed on the maps, so that the dots stand out. */
  article: '#c58aff',
};

/** The route on the map and its legend. Also told apart by people who see colors differently. */
export const groundColors = { path: colors.route, gravel: '#ffc53d', paved: '#a3a9b1', unknown: '#ff7ab8' };

export type IconName = ComponentProps<typeof Ionicons>['name'];

type ButtonProps = {
  title: string;
  icon?: IconName;
  kind?: 'primary' | 'plain';
  disabled?: boolean;
  onPress: () => void;
};

/** In the web version the most important button is filled with the color of the text. */
const PRIMARY = WEB ? { backgroundColor: colors.text } : { backgroundColor: colors.fill, borderColor: colors.muted };
const ON_PRIMARY = WEB ? colors.background : colors.text;

export function Button({ title, icon, kind = 'plain', disabled, onPress }: ButtonProps) {
  const color = kind === 'primary' ? ON_PRIMARY : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && PRIMARY,
        (pressed || disabled) && { opacity: 0.5 },
      ]}
    >
      {icon && <Ionicons name={icon} size={WEB ? 16 : 18} color={color} />}
      <Text style={[styles.buttonText, { color }]}>{title}</Text>
    </Pressable>
  );
}

/** One of several views next to each other. */
export function Tab({ title, selected, onPress }: { title: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="tab"
      aria-selected={selected}
      onPress={onPress}
      style={[styles.button, { flex: 1 }, selected && { borderColor: colors.text }]}
    >
      <Text style={[styles.buttonText, { color: selected ? colors.text : colors.muted }]}>{title}</Text>
    </Pressable>
  );
}

export function RoundButton({ icon, label, active, onPress }: {
  icon: IconName; label: string; active?: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.round, active && { backgroundColor: colors.text }, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={22} color={active ? colors.background : colors.text} />
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        keyboardAppearance="dark"
        {...props}
        style={[styles.input, props.multiline && { minHeight: 88, textAlignVertical: 'top' }]}
      />
    </View>
  );
}

/** `compact` puts everything in one row, for panels on top of the map. */
export function Stats({ items, compact }: { items: [label: string, value: string][]; compact?: boolean }) {
  return (
    <View style={compact ? { flexDirection: 'row', gap: 8 } : styles.stats}>
      {items.map(([label, value]) => (
        <View key={label} style={compact ? { flex: 1 } : { minWidth: 76 }}>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
          <Text style={styles.statLabel}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

export function Row({ title, detail, left, onPress }: {
  title: string; detail?: string; left?: ReactNode; onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      {left}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>{title}</Text>
        {!!detail && <Text style={styles.rowDetail} numberOfLines={2}>{detail}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}

export function Empty({ title, text }: { title: string; text: string }) {
  return (
    <View style={{ padding: 32, gap: 6 }}>
      <Text style={[styles.rowTitle, { textAlign: 'center' }]}>{title}</Text>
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

/** One choice out of several. */
export function Choice({ label, detail, selected, onPress }: {
  label: string; detail?: string; selected: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={selected}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: CONTROL }}
    >
      <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={colors.text} />
      <View style={{ flex: 1 }}>
        <Text style={styles.text}>{label}</Text>
        {!!detail && <Text style={styles.small}>{detail}</Text>}
      </View>
    </Pressable>
  );
}

/** Turns something on or off, or chooses one of several, in less room than a switch or a list. */
export function Chip({ title, role, on, onPress }: { title: string; role: 'switch' | 'radio'; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole={role}
      aria-checked={on}
      onPress={onPress}
      style={({ pressed }) => [styles.button, on && PRIMARY, pressed && { opacity: 0.5 }]}
    >
      <Text style={[styles.small, { color: on ? ON_PRIMARY : colors.text }]}>{title}</Text>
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

/** The height of buttons and of what else can be tapped. */
export const CONTROL = WEB ? 33 : 44;

/** There are only these three kinds of text. Small text is muted. The phone also has large numbers for the way. */
const title = { fontSize: WEB ? 16 : 18, fontWeight: WEB ? '500' : '700', color: colors.text } as const;
const text = { fontSize: 16, lineHeight: 22, color: colors.text } as const;
const small = { fontSize: 13, lineHeight: 18, color: colors.muted } as const;

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  /** What lies over the map in the web version. */
  card: { borderRadius: 20, overflow: 'hidden', backgroundColor: colors.background, boxShadow: '0 1px 8px rgba(0, 0, 0, 0.3)' },
  // The width only matters on large screens.
  content: { padding: 16, gap: 16, paddingBottom: 48, width: '100%', maxWidth: 720, alignSelf: 'center' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: CONTROL,
    ...(WEB
      ? { paddingHorizontal: 12, borderRadius: 99, borderWidth: 2, borderColor: 'transparent', backgroundColor: colors.fill }
      : { paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.background }),
  },
  buttonText: { ...text, fontWeight: WEB ? '400' : '700' },
  round: {
    width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.background, borderWidth: 1, borderColor: colors.line,
  },
  label: small,
  input: {
    minHeight: CONTROL, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.background,
    paddingHorizontal: 12, paddingVertical: WEB ? 5 : 10, fontSize: 16, color: colors.text,
  },
  stats: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 10 },
  value: { ...title, fontVariant: ['tabular-nums'] },
  statLabel: small,
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 16, paddingVertical: 10,
    backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  rowTitle: title,
  rowDetail: small,
  text,
  small,
  heading: title,
});
