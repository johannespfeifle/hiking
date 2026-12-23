import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Alert } from '../../components/alert';
import { Text } from '../../components/Text';
import { Button, confirmDelete, corner, Empty, Field, styles } from '../../components/ui';
import { store } from '../../data';
import { useUnsaved } from '../../services/useUnsaved';

const EMOJI = ['❤️', '🚩', '⭐️', '⛰️', '🛖', '⛺️', '💧', '🌲', '🍽️', '🏖️', '🏛️', '📷', '🚗', '🛏️'];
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
  const remove = () =>
    confirmDelete('this list', () => {
      if (store.deleteList(id)) {
        release();
        router.back();
      } else Alert.alert('List not deleted', 'Move or delete its places first. The last list always stays.');
    });

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: isNew ? 'New list' : 'List' }} />
      <Field label="Name" value={name} onChangeText={setName} autoFocus={isNew} returnKeyType="done" />
      <Text style={styles.label}>Icon</Text>
      <View style={styles.buttons}>
        {EMOJI.map((e) => (
          <Pressable
            key={e}
            accessibilityRole="radio"
            accessibilityState={{ checked: e === emoji }}
            onPress={() => setEmoji(e)}
            style={[styles.button, e === emoji && { borderColor: color, borderWidth: 2 }]}
          >
            <Text style={{ fontSize: 22 }}>{e}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.label}>Color</Text>
      <View style={styles.buttons}>
        {COLORS.map((c, i) => (
          <Pressable
            key={c}
            accessibilityRole="radio"
            accessibilityLabel={`Color ${i + 1}`}
            accessibilityState={{ checked: c === color }}
            onPress={() => setColor(c)}
            style={{ width: 44, height: 44, borderRadius: corner(22), backgroundColor: c, borderWidth: c === color ? 4 : 0, borderColor: '#fff' }}
          />
        ))}
      </View>
      <Button title="Save" kind="primary" onPress={save} />
      {!isNew && <Button title="Delete list" icon="trash-outline" onPress={remove} />}
    </ScrollView>
  );
}
