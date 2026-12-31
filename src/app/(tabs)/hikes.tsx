import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { SmallProfile } from '../../components/Profile';
import { Text } from '../../components/Text';
import { Choice, colors, confirmDelete, Empty, OnOff, Row, Stats, styles, useRowMenu } from '../../components/ui';
import { store, useStore } from '../../data';
import { formatDistance, formatHeight, hikeText, routeText } from '../../lib/format';
import { ALL_SPORTS, SPORTS, toSport } from '../../lib/sports';
import type { Sport } from '../../lib/types';
import { levelHikes, levelRoutes } from '../../services/level';
import { useMapState } from '../../services/mapState';
import { isFollowed } from '../../services/navigation';
import { canRecord } from '../../services/recording';
import { deleteHike, deleteRoute } from '../../services/remove';
import { useFit } from '../../services/useFit';
import { useLineSetting } from '../../services/useSavedLines';

const TABS = { planned: 'Planned', walked: 'Recorded' };

export default function Hikes() {
  const [tab, setTab] = useState<keyof typeof TABS>('planned');
  const lines = tab === 'planned' ? 'plannedOnMap' : 'walkedOnMap';
  const onMap = useLineSetting(lines);
  const [tabsHeight, setTabsHeight] = useState(0);
  return (
    <View style={styles.screen}>
      <View style={local.top} onLayout={(e) => setTabsHeight(e.nativeEvent.layout.height)}>
        <Choice tabs titles={TABS} value={tab} onChange={setTab} />
        <View style={local.onMap}>
          <Text aria-hidden style={[styles.small, { color: colors.text }]}>On the map</Text>
          <OnOff label="On the map" value={onMap} onChange={(on) => store.setSetting(lines, on ? 'on' : 'off')} />
        </View>
      </View>
      {tab === 'planned' ? <Planned rest={tabsHeight} /> : <Walked rest={tabsHeight} />}
    </View>
  );
}

function Planned({ rest }: { rest: number }) {
  const routes = useStore((s) => s.routeList());
  useEffect(() => void levelRoutes().catch((e) => console.warn('Heights of the routes:', e)), []);
  const { shown } = useMapState();
  const { opened, menuOf } = useRowMenu();
  const fit = useFit(rest);

  return (
    <FlatList
      {...fit}
      data={routes}
      extraData={[shown, opened]}
      keyExtractor={(r) => r.id}
      ListEmptyComponent={<Empty title="No routes yet" text='Tap "Plan" to draw one on the map, or import a GPX file.' />}
      renderItem={({ item: r, index }) => (
        <Row
          title={r.name}
          detail={routeText(r)}
          picture={<SmallProfile type="route" id={r.id} updatedAt={r.updatedAt} />}
          last={index === routes.length - 1}
          on={shown?.type === 'route' && shown.id === r.id}
          menu={menuOf(r.id, [
            { title: 'Edit', onPress: () => router.push(`/route/${r.id}?edit=1`) },
            { title: 'Delete', onPress: () => confirmDelete(isFollowed(r.id) ? 'the route you are following' : 'this route', () => deleteRoute(r.id)) },
          ])}
          onPress={() => router.push(`/route/${r.id}`)}
        />
      )}
    />
  );
}

function Walked({ rest }: { rest: number }) {
  const all = useStore((s) => s.hikes());
  const has = ALL_SPORTS.filter((s) => all.some((h) => toSport(h.sport) === s));
  const [chosen, setChosen] = useState<Sport | 'all'>('all');
  // The last one of its kind can be deleted.
  const only = chosen !== 'all' && has.length > 1 && has.includes(chosen) ? chosen : 'all';
  const hikes = only === 'all' ? all : all.filter((h) => toSport(h.sport) === only);
  const titles = { all: 'All', ...Object.fromEntries(has.map((s) => [s, SPORTS[s].many])) } as Record<Sport | 'all', string>;
  const count = only !== 'all' ? SPORTS[only].many : has.length === 1 ? SPORTS[has[0]].many : 'Recorded';
  useEffect(() => void levelHikes().catch((e) => console.warn('Heights of the hikes:', e)), []);
  const { shown } = useMapState();
  const { opened, menuOf } = useRowMenu();
  const fit = useFit(rest);
  const total = (key: 'distance' | 'ascent') => hikes.reduce((sum, h) => sum + h[key], 0);

  return (
    <FlatList
      {...fit}
      data={hikes}
      extraData={[shown, opened]}
      keyExtractor={(h) => h.id}
      ListHeaderComponent={
        hikes.length > 0 ? (
          <View style={{ paddingHorizontal: 16, paddingVertical: 8, gap: 10 }}>
            {has.length > 1 && <Choice titles={titles} value={only} onChange={setChosen} />}
            <Stats
              items={[
                [count, String(hikes.length)],
                ['Distance', formatDistance(total('distance'))],
                ['Ascent', formatHeight(total('ascent'))],
              ]}
            />
          </View>
        ) : undefined
      }
      ListEmptyComponent={<Empty title="No hikes yet" text={canRecord ? 'Tap the circle in the menu to record your first hike. Hold it for a run or a ride.' : 'What you record on your phone appears here after a sync.'} />}
      renderItem={({ item: h, index }) => (
        <Row
          title={h.name}
          detail={hikeText(h)}
          picture={<SmallProfile type="hike" id={h.id} updatedAt={h.updatedAt ?? 0} />}
          last={index === hikes.length - 1}
          on={shown?.type === 'hike' && shown.id === h.id}
          menu={menuOf(h.id, [
            { title: 'Edit', onPress: () => router.push(`/hike/${h.id}?edit=1`) },
            { title: 'Delete', onPress: () => confirmDelete(`this ${SPORTS[toSport(h.sport)].name.toLowerCase()}`, () => deleteHike(h.id)) },
          ])}
          onPress={() => router.push(`/hike/${h.id}`)}
        />
      )}
    />
  );
}

const local = StyleSheet.create({
  top: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 16, paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  onMap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
