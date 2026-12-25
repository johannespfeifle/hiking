import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, SectionList, View } from 'react-native';
import { Text } from '../../components/Text';
import { Button, colors, Empty, Field, Icon, Row, styles } from '../../components/ui';
import { store, useStore } from '../../data';
import { getMap, setMap, useMapState } from '../../services/mapState';
import { useFit } from '../../services/useFit';

/** With fewer places, looking is quicker than searching. */
const MANY = 8;
/** The lists that are folded, by their ids. */
const FOLDED = 'foldedLists';

export default function Places() {
  const lists = useStore((s) => s.lists());
  const places = useStore((s) => s.places());
  const [searchHeight, setSearchHeight] = useState(0);
  const fit = useFit(searchHeight);
  const [query, setQuery] = useState('');
  const { selectedPlace } = useMapState();
  const folded = useStore((s) => s.getSetting(FOLDED) ?? '').split(' ').filter(Boolean);
  const fold = (id: string) => store.setSetting(FOLDED, (folded.includes(id) ? folded.filter((f) => f !== id) : [...folded, id]).join(' '));

  const q = query.trim().toLocaleLowerCase();
  const matching = q ? places.filter((p) => `${p.name}\n${p.note}`.toLocaleLowerCase().includes(q)) : places;
  const sections = lists
    .map((list) => {
      const inList = matching.filter((p) => p.listId === list.id);
      // What is searched for has to be in view.
      const open = !!q || !folded.includes(list.id);
      return { list, open, count: inList.length, data: open ? inList : [] };
    })
    .filter((s) => !q || s.count > 0);

  return (
    <View style={styles.screen}>
    <SectionList
      {...fit}
      style={{ flex: 1 }}
      sections={sections}
      extraData={selectedPlace}
      keyExtractor={(p) => p.id}
      keyboardShouldPersistTaps="handled"
      stickySectionHeadersEnabled={false}
      renderSectionHeader={({ section: { list, open, count } }) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingTop: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${list.name}, ${count}`}
            aria-expanded={open}
            disabled={!!q}
            onPress={() => fold(list.id)}
            style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34 }, pressed && { opacity: 0.6 }]}
          >
            <Icon name={open ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.muted} />
            <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1}>{list.emoji} {list.name} ({count})</Text>
          </Pressable>
          <Text
            accessibilityRole="button"
            accessibilityLabel={`Edit list ${list.name}`}
            onPress={() => router.push(`/list/${list.id}`)}
            style={[styles.buttonText, { padding: 6, marginRight: -6 }]}
          >
            Edit
          </Text>
        </View>
      )}
      renderItem={({ item }) => (
        <Row
          title={item.name}
          detail={[item.rough ? 'Rough spot' : '', item.note].filter(Boolean).join(' · ')}
          on={item.id === selectedPlace}
          // The list stays open, to look at one after the other.
          onPress={() => setMap(item.id === getMap().selectedPlace ? { selectedPlace: null } : { selectedPlace: item.id, focus: [item] })}
          onOpen={() => router.push(`/place/${item.id}`)}
        />
      )}
      ListEmptyComponent={<Empty title="No matches" text="No saved place has this text in its name or note." />}
      ListFooterComponent={
        <View style={{ padding: 16, gap: 12 }}>
          {places.length === 0 && (
            <Empty title="No places yet" text="Press and hold a spot on the map to save it." />
          )}
          <View style={styles.buttons}>
            <Button title="New list" onPress={() => router.push('/list/new')} />
            <Button title="Import from Google Maps" onPress={() => router.push('/import')} />
          </View>
        </View>
      }
    />
      {(places.length > MANY || !!query) && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 12 }} onLayout={(e) => setSearchHeight(e.nativeEvent.layout.height)}>
          <Field plain label="Search saved places" value={query} onChangeText={setQuery} clearButtonMode="while-editing" />
        </View>
      )}
    </View>
  );
}
