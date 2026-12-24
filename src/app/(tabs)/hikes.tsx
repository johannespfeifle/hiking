import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { attempt, Button, Empty, Row, Stats, styles, Tab } from '../../components/ui';
import { useStore } from '../../data';
import { formatDate, formatDistance, formatDuration, formatHeight } from '../../lib/format';
import { walkingTimeMs } from '../../lib/geo';
import { importGpx } from '../../services/files';
import { getMap, setMap } from '../../services/mapState';
import { canRecord } from '../../services/recording';
import { useFit } from '../../services/useFit';

const TABS = { planned: 'Planned', walked: 'Walked' };

export default function Hikes() {
  const [tab, setTab] = useState<keyof typeof TABS>('planned');
  const [tabsHeight, setTabsHeight] = useState(0);
  return (
    <View style={styles.screen}>
      <View style={{ flexDirection: 'row', paddingHorizontal: 16, gap: 8 }} onLayout={(e) => setTabsHeight(e.nativeEvent.layout.height)}>
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((key) => (
          <Tab key={key} title={TABS[key]} selected={key === tab} onPress={() => setTab(key)} />
        ))}
      </View>
      {tab === 'planned' ? <Planned rest={tabsHeight} /> : <Walked rest={tabsHeight} />}
    </View>
  );
}

function Planned({ rest }: { rest: number }) {
  const routes = useStore((s) => s.routeList());
  const fit = useFit(rest);

  const plan = () => {
    // Keep an unfinished plan instead of silently dropping it.
    if (!getMap().plan) {
      setMap({ plan: { routeId: null, waypoints: [], overnight: [] }, shown: null, selectedPlace: null, candidate: null });
    }
    router.navigate('/');
  };
  const importFile = () =>
    attempt('Import failed', async () => {
      const id = await importGpx();
      if (id) router.push(`/route/${id}`);
    });

  return (
    <FlatList
      {...fit}
      data={routes}
      keyExtractor={(r) => r.id}
      ListHeaderComponent={
        <View style={[styles.buttons, { padding: 16 }]}>
          <Button title="Plan a route" icon="add" kind="primary" onPress={plan} />
          <Button title="Import GPX" icon="download-outline" onPress={importFile} />
        </View>
      }
      ListEmptyComponent={<Empty title="No routes yet" text="Plan one on the map or import a GPX file." />}
      renderItem={({ item: r }) => (
        <Row
          title={r.name}
          detail={
            r.days.length > 1
              ? `${r.days.length} days: ${r.days.map((d) => formatDistance(d.distance)).join(' + ')}`
              : `${formatDistance(r.distance)}, ${formatHeight(r.ascent)} up, about ${formatDuration(
                  walkingTimeMs(r.distance, r.ascent, r.descent),
                )}`
          }
          onPress={() => router.push(`/route/${r.id}`)}
        />
      )}
    />
  );
}

function Walked({ rest }: { rest: number }) {
  const hikes = useStore((s) => s.hikes());
  const fit = useFit(rest);
  const total = (key: 'distance' | 'ascent') => hikes.reduce((sum, h) => sum + h[key], 0);

  return (
    <FlatList
      {...fit}
      data={hikes}
      keyExtractor={(h) => h.id}
      ListHeaderComponent={
        hikes.length > 0 ? (
          <View style={{ padding: 16 }}>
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
      ListEmptyComponent={<Empty title="No hikes yet" text={canRecord ? 'Tap the red button to record your first hike.' : 'Hikes recorded on your phone appear here after a sync.'} />}
      renderItem={({ item: h }) => (
        <Row
          title={h.name}
          detail={`${formatDate(h.startedAt)}: ${formatDistance(h.distance)}, ${formatHeight(h.ascent)} up, ${formatDuration(h.activeMs)}`}
          onPress={() => router.push(`/hike/${h.id}`)}
        />
      )}
    />
  );
}
