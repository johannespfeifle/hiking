import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, SectionList, StyleSheet, View } from 'react-native';
import { addList, ListEditor } from '../../components/ListEditor';
import { PlacePhoto } from '../../components/PlacePhoto';
import { Text } from '../../components/Text';
import { Button, colors, confirmDelete, CONTROL, Empty, Icon, onHold, Row, styles, useRowMenu } from '../../components/ui';
import { store, useStore } from '../../data';
import type { PlaceList } from '../../lib/types';
import { deletePlace } from '../../services/files';
import { setMap, useMapState } from '../../services/mapState';
import { useFit } from '../../services/useFit';

/** The list that is open, by its id. Only one is, so that ten of them stay easy to survey. */
const OPEN = 'openList';

export default function Places() {
  const lists = useStore((s) => s.lists());
  const places = useStore((s) => s.places());
  /** The height of what stands below the lists: what to do with the ticked places. */
  const [bottom, setBottom] = useState(0);
  const fit = useFit(bottom);
  const { selectedPlace } = useMapState();
  const openList = useStore((s) => s.getSetting(OPEN));

  /** The list that is being changed, and its places that are ticked. */
  const [editing, setEditing] = useState<string | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const edit = (id: string | null) => {
    setEditing(id);
    setTicked([]);
    // It is still open when that is done.
    if (id) store.setSetting(OPEN, id);
  };
  const toggle = (id: string) => {
    edit(null);
    store.setSetting(OPEN, openList === id ? '' : id);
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

  const sections = lists.map((list) => {
    const inList = places.filter((p) => p.listId === list.id);
    const open = list.id === openList;
    return { list, open, count: inList.length, data: open ? inList : [] };
  });

  // The list that was opened comes to the top of the window, which can be low. One that was closed from its end does too, as nothing is left
  // there. All above it are closed, so its spot is known before they are drawn.
  const { ref: scroller } = fit;
  const lineHeight = useRef<number>(CONTROL);
  const scrolled = useRef(0);
  const openAt = sections.findIndex((s) => s.open);
  const wasAt = useRef(openAt);
  useEffect(() => {
    const before = wasAt.current;
    wasAt.current = openAt;
    const y = (openAt < 0 ? before : openAt) * lineHeight.current;
    if (openAt === before || (openAt < 0 && scrolled.current <= y)) return;
    const responder: ComponentRef<typeof ScrollView> | undefined = scroller.current?.getScrollResponder();
    responder?.scrollTo({ y, animated: false });
  }, [openAt, scroller]);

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
        {...fit}
        onScroll={(e) => (scrolled.current = e.nativeEvent.contentOffset.y)}
        automaticallyAdjustKeyboardInsets
        style={{ flex: 1 }}
        sections={sections}
        extraData={[selectedPlace, editing, ticked, opened]}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        // The title of the open list stays in reach, however long the list is. The form of a list that is changed is too tall for that.
        stickySectionHeadersEnabled={editing === null}
        windowSize={3} // Every place that is drawn loads its photo, so only the ones close to the window are.
        updateCellsBatchingPeriod={10} // So they have to come fast.
        renderSectionHeader={({ section: { list, open, count, data } }) =>
          list.id === editing ? (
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
            <View style={local.outer} onLayout={(e) => (lineHeight.current = e.nativeEvent.layout.height)}>
              <ListTitle list={list} count={count} open={open} first={list === lists[0]} onPress={() => toggle(list.id)} onEdit={() => edit(list.id)} />
            </View>
          )
        }
        renderItem={({ item, section: { list } }) => (
          <Row
            title={item.name}
            detail={[item.rough ? 'Rough spot' : '', item.note].filter(Boolean).join(' · ')}
            photo={<PlacePhoto place={item} emoji={list.emoji} />}
            on={item.id === selectedPlace}
            chosen={list.id === editing ? ticked.includes(item.id) : undefined}
            menu={list.id === editing ? undefined : menuOf(item.id, [
              { title: 'Edit', onPress: () => router.push(`/place/${item.id}?edit=1`) },
              { title: 'Delete', onPress: () => removeOne(item.id) },
            ])}
            onPress={() => (list.id === editing ? tick(item.id) : router.push(`/place/${item.id}`))}
          />
        )}
        renderSectionFooter={({ section: { open, count } }) =>
          !open ? null : count > 0 ? <View style={{ height: 6 }} /> : <Text style={[styles.small, local.empty]}>Hold a spot on the map to save it in one of your lists.</Text>
        }
        ListFooterComponent={
          <View style={local.outer}>
            <View style={local.below}>
              {places.length === 0 && openAt < 0 && <Empty title="No places yet" text="Hold a spot on the map to save it." />}
              <View style={styles.buttons}>
                <Button title="New list" onPress={() => edit(addList())} />
                <Button title="Import from Google Maps" onPress={() => router.push('/import')} />
              </View>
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
    </View>
  );
}

/** One line for each list. Only the open one can be changed from here, the others by holding them. */
function ListTitle({ list, count, open, first, onPress, onEdit }: {
  list: PlaceList; count: number; open: boolean; first: boolean; onPress: () => void; onEdit: () => void;
}) {
  return (
    <View style={[local.line, first && { borderTopWidth: 0 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${list.name}, ${count}`}
        aria-expanded={open}
        onPress={onPress}
        {...onHold(onEdit)}
        style={({ pressed }) => [local.title, pressed && { opacity: 0.6 }]}
      >
        <Text style={[styles.text, local.symbol]}>{list.emoji}</Text>
        <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1}>{list.name}</Text>
        <Text style={styles.small}>{count}</Text>
      </Pressable>
      {open && (
        <Text accessibilityRole="button" accessibilityLabel={`Edit list ${list.name}`} onPress={onEdit} style={[styles.buttonText, local.edit]}>
          Edit
        </Text>
      )}
      {/* The title says the same to a screen reader. */}
      <Pressable aria-hidden focusable={false} tabIndex={-1} onPress={onPress} style={local.arrow}>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const local = StyleSheet.create({
  /** Places scroll below the title of their list. */
  outer: { paddingHorizontal: 16, backgroundColor: colors.background },
  line: { flexDirection: 'row', alignItems: 'center', height: CONTROL, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  title: { flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 8 },
  symbol: { width: 24, textAlign: 'center' },
  edit: { paddingHorizontal: 10, paddingVertical: 8 },
  arrow: { alignSelf: 'stretch', justifyContent: 'center', paddingLeft: 10, marginRight: -2, paddingRight: 2 },
  empty: { paddingHorizontal: 16, paddingBottom: 12 },
  below: { paddingVertical: 14, gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
});
