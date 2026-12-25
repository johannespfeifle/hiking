import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Alert } from '../../components/alert';
import { Page } from '../../components/Page';
import { Button, Chip, colors, confirmDelete, Empty, Field, Section, styles } from '../../components/ui';
import { store } from '../../data';
import { PINS } from '../../data/store';
import { deleteList } from '../../services/files';
import { setMap } from '../../services/mapState';
import { useUnsaved } from '../../services/useUnsaved';

const EMOJI = ['❤️', '🚩', '⭐️', '⛰️', '🛖', '⛺️', '💧', '🌲', '🍽️', '🏖️', '🏛️', '📷', '🚗', '🛏️', ...PINS.map(([e]) => e)];
const COLORS = ['#d64545', '#2f7d4f', '#c98a1b', '#1f5fbf', '#7a4bb5', '#0f8a8a', '#5f6b64'];

export default function ListScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const [list] = useState(() => (isNew ? { name: '', emoji: '⛰️', color: COLORS[3] } : store.getList(id)));
  const [name, setName] = useState(list?.name ?? '');
  const [emoji, setEmoji] = useState(list?.emoji ?? '');
  const [color, setColor] = useState(list?.color ?? '');

  const release = useUnsaved(!!list && (name !== list.name || emoji !== list.emoji || color !== list.color));

  if (!list) return <Empty title="List not found" text="It may have been deleted." />;

  const save = () => {
    store.saveList({ id: isNew ? undefined : id, name: name.trim() || 'Unnamed list', emoji, color });
    release();
    router.back();
  };
  const remove = () => {
    const inside = store.places().filter((p) => p.listId === id).length;
    confirmDelete(inside > 0 ? `this list and ${inside === 1 ? 'the place' : `all ${inside} places`} in it` : 'this list', () => {
      if (deleteList(id)) {
        setMap({ selectedPlace: null });
        release();
        router.back();
      } else Alert.alert('List not deleted', 'The last list always stays.');
    });
  };

  return (
    <Page>
      <Stack.Screen options={{ title: isNew ? 'New list' : 'List' }} />
      <Field label="Name" value={name} onChangeText={setName} autoFocus={isNew} returnKeyType="done" />
      <Section title="Icon">
        <View style={styles.buttons}>
          {EMOJI.map((e) => <Chip key={e} role="radio" title={e} on={e === emoji} color={color} onPress={() => setEmoji(e)} />)}
        </View>
      </Section>
      <Section title="Color">
        <View style={styles.buttons}>
          {COLORS.map((c, i) => (
            <Pressable
              key={c}
              accessibilityRole="radio"
              accessibilityLabel={`Color ${i + 1}`}
              aria-checked={c === color}
              onPress={() => setColor(c)}
              style={[local.color, { backgroundColor: c }, c === color && { borderWidth: 3 }]}
            />
          ))}
        </View>
      </Section>
      <View style={styles.buttons}>
        <Button title="Save" kind="primary" onPress={save} />
        {!isNew && <Button title="Delete list" onPress={remove} />}
      </View>
    </Page>
  );
}

const local = StyleSheet.create({
  color: { width: 32, height: 32, borderRadius: 16, borderColor: colors.text },
});
