import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { store } from '../data';
import { PINS } from '../data/store';
import type { PlaceList } from '../lib/types';
import { deleteList } from '../services/files';
import { setMap } from '../services/mapState';
import { Alert } from './alert';
import { Text, TextInput } from './Text';
import { Button, Chip, colors, confirmDelete, CONTROL, styles } from './ui';

const EMOJI = ['❤️', '🚩', '⭐️', '⛰️', '🛖', '⛺️', '💧', '🌲', '🍽️', '🏖️', '🏛️', '📷', '🚗', '🛏️', ...PINS.map(([e]) => e)];
const COLORS = ['#d64545', '#2f7d4f', '#c98a1b', '#1f5fbf', '#7a4bb5', '#0f8a8a', '#5f6b64'];

const NEW = 'New list';
export const addList = () => store.saveList({ name: NEW, emoji: EMOJI[3], color: COLORS[3] });

/** The title of a list while it is changed, in the same place where it is read. Everything counts at once, so there is nothing to save. */
export function ListEditor({ list, first, last, count, all, onAll, onDone }: {
  list: PlaceList; first: boolean; last: boolean; count: number;
  /** Whether all of its places are ticked. */
  all: boolean; onAll: () => void; onDone: () => void;
}) {
  const [name, setName] = useState(list.name);
  const [look, setLook] = useState(false);
  const typed = useRef(name);
  const change = (part: Partial<PlaceList>) => {
    const now = store.getList(list.id);
    if (now) store.saveList({ ...now, ...part });
  };
  // Also when the window closes. Not with every letter, because all pins on the map would be drawn again.
  const keepName = () => {
    const text = typed.current.trim();
    const now = store.getList(list.id);
    if (now && text && text !== now.name) store.saveList({ ...now, name: text });
  };
  const leave = useRef(keepName);
  useEffect(() => {
    leave.current = keepName;
  });
  useEffect(() => () => leave.current(), []);

  const remove = () =>
    confirmDelete(count > 0 ? `this list and ${count === 1 ? 'the place' : `all ${count} places`} in it` : 'this list', () => {
      if (!deleteList(list.id)) return Alert.alert('List not deleted', 'The last list always stays.');
      setMap({ selectedPlace: null });
      onDone();
    });

  return (
    <View style={local.editor}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Icon and color"
          aria-expanded={look}
          onPress={() => setLook(!look)}
          style={({ pressed }) => [local.icon, { borderColor: list.color }, pressed && { opacity: 0.5 }]}
        >
          <Text style={styles.text}>{list.emoji}</Text>
        </Pressable>
        <TextInput
          accessibilityLabel="Name of the list"
          value={name}
          onChangeText={(text) => {
            typed.current = text;
            setName(text);
          }}
          onBlur={keepName}
          autoFocus={list.name === NEW}
          selectTextOnFocus={list.name === NEW}
          returnKeyType="done"
          keyboardAppearance="dark"
          style={[styles.input, { flex: 1 }]}
        />
        <View>
          <Button title="Done" kind="primary" onPress={onDone} />
        </View>
      </View>
      {look && (
        <>
          <View style={styles.buttons}>
            {EMOJI.map((e) => <Chip key={e} role="radio" title={e} on={e === list.emoji} color={list.color} onPress={() => change({ emoji: e })} />)}
          </View>
          <View style={styles.buttons}>
            {COLORS.map((c, i) => (
              <Pressable
                key={c}
                accessibilityRole="radio"
                accessibilityLabel={`Color ${i + 1}`}
                aria-checked={c === list.color}
                onPress={() => change({ color: c })}
                style={[local.color, { backgroundColor: c }, c === list.color && { borderWidth: 3 }]}
              />
            ))}
          </View>
        </>
      )}
      <View style={styles.buttons}>
        <Button title="Up" disabled={first} onPress={() => store.moveList(list.id, -1)} />
        <Button title="Down" disabled={last} onPress={() => store.moveList(list.id, 1)} />
        {count > 1 && <Button title={all ? 'Choose none' : 'Choose all'} onPress={onAll} />}
        <Button title="Delete list" onPress={remove} />
      </View>
      {count > 0 && <Text style={styles.small}>Tap places to choose them. Then move or delete them.</Text>}
    </View>
  );
}

const local = StyleSheet.create({
  editor: { gap: 10, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
  icon: { width: CONTROL, height: CONTROL, borderRadius: CONTROL / 2, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  color: { width: 32, height: 32, borderRadius: 16, borderColor: colors.text },
});
