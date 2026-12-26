import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { attempt, Button, Empty, Row, Stats, styles, Tabs, Toggle } from '../../components/ui';
import { store, useStore } from '../../data';
import { formatDistance, formatHeight, hikeText, routeText } from '../../lib/format';
import { importGpx } from '../../services/files';
import { getMap, setMap, useMapState } from '../../services/mapState';
import { canRecord } from '../../services/recording';
import { useFit } from '../../services/useFit';
import { useLineSetting } from '../../services/useSavedLines';

/** The list stays open, to look at one after the other. A second tap takes the hike off the map again. */
function showOnMap(type: 'route' | 'hike', id: string) {
  const { shown } = getMap();
  if (shown?.type === type && shown.id === id) return setMap({ shown: null });
  const points = type === 'route' ? (store.getRoute(id)?.points ?? []) : store.hikePoints(id);
  setMap({ shown: { type, id }, selectedPlace: null, candidate: null, focus: points });
}

const TABS = { planned: 'Planned', walked: 'Walked' };

const importFile = () =>
  attempt('Import failed', async () => {
    const id = await importGpx();
    if (id) router.push(`/route/${id}`);
  });

export default function Hikes() {
  const [tab, setTab] = useState<keyof typeof TABS>('planned');
  const lines = tab === 'planned' ? 'plannedOnMap' : 'walkedOnMap';
  const onMap = useLineSetting(lines);
  const [tabsHeight, setTabsHeight] = useState(0);
  return (
    <View style={styles.screen}>
      <View style={{ paddingHorizontal: 16, paddingBottom: 6, gap: 6 }} onLayout={(e) => setTabsHeight(e.nativeEvent.layout.height)}>
        <Tabs titles={TABS} open={tab} onOpen={setTab}>
          {tab === 'planned' && <Button title="Import GPX" onPress={importFile} />}
        </Tabs>
        <Toggle label="Show all on the map" value={onMap} onChange={(on) => store.setSetting(lines, on ? 'on' : 'off')} />
      </View>
      {tab === 'planned' ? <Planned rest={tabsHeight} /> : <Walked rest={tabsHeight} />}
    </View>
  );
}

function Planned({ rest }: { rest: number }) {
  const routes = useStore((s) => s.routeList());
  const { shown } = useMapState();
  const fit = useFit(rest);

  return (
    <FlatList
      {...fit}
      data={routes}
      extraData={shown}
      keyExtractor={(r) => r.id}
      ListEmptyComponent={<Empty title="No routes yet" text='Tap "Plan" to draw one on the map, or import a GPX file.' />}
      renderItem={({ item: r, index }) => (
        <Row
          title={r.name}
          detail={routeText(r)}
          last={index === routes.length - 1}
          on={shown?.type === 'route' && shown.id === r.id}
          onPress={() => showOnMap('route', r.id)}
          onOpen={() => router.push(`/route/${r.id}`)}
        />
      )}
    />
  );
}

function Walked({ rest }: { rest: number }) {
  const hikes = useStore((s) => s.hikes());
  const { shown } = useMapState();
  const fit = useFit(rest);
  const total = (key: 'distance' | 'ascent') => hikes.reduce((sum, h) => sum + h[key], 0);

  return (
    <FlatList
      {...fit}
      data={hikes}
      extraData={shown}
      keyExtractor={(h) => h.id}
      ListHeaderComponent={
        hikes.length > 0 ? (
          <View style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
            <Stats
              items={[
                ['Hikes', String(hikes.length)],
                ['Distance', formatDistance(total('distance'))],
                ['Ascent', formatHeight(total('ascent'))],
              ]}
            />
          </View>
        ) : undefined
      }
      ListEmptyComponent={<Empty title="No hikes yet" text={canRecord ? 'Tap the circle in the menu to record your first hike.' : 'Hikes recorded on your phone appear here after a sync.'} />}
      renderItem={({ item: h, index }) => (
        <Row
          title={h.name}
          detail={hikeText(h)}
          last={index === hikes.length - 1}
          on={shown?.type === 'hike' && shown.id === h.id}
          onPress={() => showOnMap('hike', h.id)}
          onOpen={() => router.push(`/hike/${h.id}`)}
        />
      )}
    />
  );
}
