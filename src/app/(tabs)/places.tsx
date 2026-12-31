import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, SectionList, View } from 'react-native';
import { addList, ListEditor } from '../../components/ListEditor';
import { LIGHT, Text } from '../../components/Text';
import { Button, colors, confirmDelete, Empty, Field, Icon, onHold, Row, styles, useRowMenu } from '../../components/ui';
import { store, useStore } from '../../data';
import { deletePlace } from '../../services/files';
import { setMap, useMapState } from '../../services/mapState';
import { useFit } from '../../services/useFit';

/** With fewer places, looking is quicker than searching. */
const MANY = 8;
/** The lists that are folded, by their ids. */
const FOLDED = 'foldedLists';

export default function Places() {
  const lists = useStore((s) => s.lists());
  const places = useStore((s) => s.places());
  /** The height of what stands below the lists: the search, or what to do with the ticked places. */
  const [bottom, setBottom] = useState(0);
  const fit = useFit(bottom);
  const [query, setQuery] = useState('');
  const { selectedPlace } = useMapState();
  const folded = useStore((s) => s.getSetting(FOLDED) ?? '').split(' ').filter(Boolean);
  const fold = (id: string) => store.setSetting(FOLDED, (folded.includes(id) ? folded.filter((f) => f !== id) : [...folded, id]).join(' '));

  /** The list that is being changed, and its places that are ticked. */
  const [editing, setEditing] = useState<string | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const edit = (id: string | null) => {
    setEditing(id);
    setTicked([]);
    setQuery('');
  };
  // Who comes back later wants to read them again.
  useFocusEffect(
    useCallback(
      () => () => {
        setEditing(null);
        setTicked([]);
      },
      [setEditing, setTicked],
    ),
  );
  const { opened, menuOf } = useRowMenu();
  const removeOne = (id: string) =>
    confirmDelete('this place', () => {
      if (selectedPlace === id) setMap({ selectedPlace: null });
      deletePlace(id);
    });
  const tick = (id: string) => setTicked(ticked.includes(id) ? ticked.filter((t) => t !== id) : [...ticked, id]);

  const q = query.trim().toLocaleLowerCase();
  const matching = q ? places.filter((p) => `${p.name}\n${p.note}`.toLocaleLowerCase().includes(q)) : places;
  const sections = lists
    .map((list) => {
      const inList = matching.filter((p) => p.listId === list.id);
      // What is searched for has to be in view.
      const open = !!q || list.id === editing || !folded.includes(list.id);
      return { list, open, count: inList.length, data: open ? inList : [] };
    })
    .filter((s) => !q || s.count > 0);

  // The list that is changed comes to the top of the window, which can be low. If it is out of reach, it stays where it is.
  const scroller = useRef<SectionList<(typeof places)[number], (typeof sections)[number]>>(null);
  const section = sections.findIndex((s) => s.list.id === editing);
  useEffect(() => {
    if (section >= 0) scroller.current?.scrollToLocation({ sectionIndex: section, itemIndex: 0 });
  }, [section]);

  // Another device can delete some of them meanwhile.
  const chosen = places.filter((p) => p.listId === editing && ticked.includes(p.id)).map((p) => p.id);
  const move = (listId: string) => {
    store.movePlaces(chosen, listId);
    setTicked([]);
  };
  const remove = () =>
    confirmDelete(chosen.length === 1 ? 'this place' : `these ${chosen.length} places`, () => {
      if (selectedPlace && chosen.includes(selectedPlace)) setMap({ selectedPlace: null });
      chosen.forEach(deletePlace);
      setTicked([]);
    });

  return (
    <View style={styles.screen}>
    <SectionList
      ref={scroller}
      {...fit}
      onScrollToIndexFailed={() => {}}
      automaticallyAdjustKeyboardInsets
      style={{ flex: 1 }}
      sections={sections}
      extraData={[selectedPlace, editing, ticked, opened]}
      keyExtractor={(p) => p.id}
      keyboardShouldPersistTaps="handled"
      stickySectionHeadersEnabled={false}
      renderSectionHeader={({ section: { list, open, count, data } }) => list.id === editing ? (
        <ListEditor
          key={list.id}
          list={list}
          first={list === lists[0]}
          last={list === lists.at(-1)}
          count={count}
          all={chosen.length === count}
          onAll={() => setTicked(chosen.length === count ? [] : data.map((p) => p.id))}
          onDone={() => edit(null)}
        />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingTop: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${list.name}, ${count}`}
            aria-expanded={open}
            disabled={!!q}
            onPress={() => fold(list.id)}
            {...onHold(() => edit(list.id))}
            style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34 }, pressed && { opacity: 0.6 }]}
          >
            <Icon name={open ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.muted} />
            <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1}>{list.emoji} {list.name} <Text style={[styles.small, { fontWeight: LIGHT }]}>({count})</Text></Text>
          </Pressable>
          <Text
            accessibilityRole="button"
            accessibilityLabel={`Edit list ${list.name}`}
            onPress={() => edit(list.id)}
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
          chosen={item.listId === editing ? ticked.includes(item.id) : undefined}
          menu={item.listId === editing ? undefined : menuOf(item.id, [
            { title: 'Edit', onPress: () => router.push(`/place/${item.id}?edit=1`) },
            { title: 'Delete', onPress: () => removeOne(item.id) },
          ])}
          onPress={() => (item.listId === editing ? tick(item.id) : router.push(`/place/${item.id}`))}
        />
      )}
      ListEmptyComponent={<Empty title="No matches" text="No saved place has this text in its name or note." />}
      ListFooterComponent={
        <View style={{ padding: 16, gap: 12 }}>
          {places.length === 0 && (
            <Empty title="No places yet" text="Press and hold a spot on the map to save it." />
          )}
          <View style={styles.buttons}>
            <Button title="New list" onPress={() => edit(addList())} />
            <Button title="Import from Google Maps" onPress={() => router.push('/import')} />
          </View>
        </View>
      }
    />
      {chosen.length > 0 && (
        <View style={{ paddingVertical: 12, gap: 8, borderTopWidth: 1, borderColor: colors.line }} onLayout={(e) => setBottom(e.nativeEvent.layout.height)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 }}>
            <Text style={styles.text}>{chosen.length} chosen{lists.length > 1 ? '. Move to' : ''}</Text>
            <Button title="Delete" onPress={remove} />
          </View>
          {lists.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 16 }}>
              {lists.filter((l) => l.id !== editing).map((l) => <Button key={l.id} title={`${l.emoji} ${l.name}`} onPress={() => move(l.id)} />)}
            </ScrollView>
          )}
        </View>
      )}
      {editing === null && (places.length > MANY || !!query) && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 12 }} onLayout={(e) => setBottom(e.nativeEvent.layout.height)}>
          <Field plain label="Search saved places" value={query} onChangeText={setQuery} clearButtonMode="while-editing" />
        </View>
      )}
    </View>
  );
}
