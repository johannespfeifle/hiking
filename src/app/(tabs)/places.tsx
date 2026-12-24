import { router } from 'expo-router';
import { useState } from 'react';
import { SectionList, View } from 'react-native';
import { Text } from '../../components/Text';
import { Button, Empty, Field, Row, styles } from '../../components/ui';
import { useStore } from '../../data';
import { useFit } from '../../services/useFit';

export default function Places() {
  const lists = useStore((s) => s.lists());
  const places = useStore((s) => s.places());
  const [searchHeight, setSearchHeight] = useState(0);
  const fit = useFit(searchHeight);
  const [query, setQuery] = useState('');

  const q = query.trim().toLocaleLowerCase();
  const matching = q ? places.filter((p) => `${p.name}\n${p.note}`.toLocaleLowerCase().includes(q)) : places;
  const sections = lists
    .map((list) => ({ list, data: matching.filter((p) => p.listId === list.id) }))
    .filter((s) => !q || s.data.length > 0);

  return (
    <View style={styles.screen}>
    <SectionList
      {...fit}
      style={{ flex: 1 }}
      sections={sections}
      keyExtractor={(p) => p.id}
      keyboardShouldPersistTaps="handled"
      stickySectionHeadersEnabled={false}
      renderSectionHeader={({ section: { list, data } }) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 16, paddingBottom: 8 }}>
          <Text style={styles.text}>{list.emoji}</Text>
          <Text style={[styles.heading, { flex: 1 }]}>{list.name}</Text>
          <Text style={styles.rowDetail}>{data.length}</Text>
          <Text
            accessibilityRole="button"
            accessibilityLabel={`Edit list ${list.name}`}
            onPress={() => router.push(`/list/${list.id}`)}
            style={[styles.text, { padding: 8 }]}
          >
            Edit
          </Text>
        </View>
      )}
      renderItem={({ item }) => (
        <Row title={item.name} detail={item.note} onPress={() => router.push(`/place/${item.id}`)} />
      )}
      ListEmptyComponent={<Empty title="No matches" text="No saved place has this text in its name or note." />}
      ListFooterComponent={
        <View style={{ padding: 16, gap: 12 }}>
          {places.length === 0 && (
            <Empty title="No places yet" text="Press and hold a spot on the map to save it." />
          )}
          <Button title="New list" icon="add" onPress={() => router.push('/list/new')} />
          <Button title="Import from Google Maps" icon="download-outline" onPress={() => router.push('/import')} />
        </View>
      }
    />
      <View style={{ paddingHorizontal: 16, paddingVertical: 8 }} onLayout={(e) => setSearchHeight(e.nativeEvent.layout.height)}>
        <Field label="Search saved places" value={query} onChangeText={setQuery} clearButtonMode="while-editing" />
      </View>
    </View>
  );
}
