import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { Alert } from './alert';
import { Text } from './Text';
import { store } from '../data';
import { keepHeights, toggleOvernight, undo, type PlanPoints } from '../lib/days';
import { formatDate, formatDistance, formatDuration, formatHeight } from '../lib/format';
import { walkingTimeMs } from '../lib/geo';
import { setMap, type MapState } from '../services/mapState';
import type { PlannedRoute } from '../services/usePlannedRoute';
import { DayStrip } from './DayStrip';
import { Button, OnOff, Stats, styles } from './ui';
import { WaySummary } from './WaySummary';

export function PlanPanel({ plan, route, followTrails, corner }: {
  plan: NonNullable<MapState['plan']>;
  route: PlannedRoute;
  followTrails: boolean;
  corner?: ReactNode;
}) {
  const { waypoints, overnight, routeId } = plan;
  const last = waypoints.length - 1;
  const dayEnded = overnight.includes(last);
  const { measured, status, problem } = route;
  const enough = waypoints.length >= 2;
  const done = status === 'done';

  const update = (next: PlanPoints) => setMap({ plan: { routeId, ...next } });
  const multiDay = measured.days.length > 1;
  const close = () => setMap({ plan: null });
  const cancel = () => {
    if (waypoints.length === 0) return close();
    Alert.alert('Discard this plan?', routeId ? 'The saved route stays as it was.' : undefined, [
      { text: 'Keep planning', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: close },
    ]);
  };
  const save = () => {
    const old = routeId ? store.getRoute(routeId) : null;
    const base = old ?? { name: `Route from ${formatDate(Date.now())}`, note: '' };
    const id = store.saveRoute({ ...base, waypoints, overnight: overnight.filter((i) => i < last), ...keepHeights(measured, plan, old) });
    setMap({ plan: null, shown: { type: 'route', id } });
    router.push(`/route/${id}`);
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 12 }}>
          {enough && multiDay ? (
            <>
              <DayStrip days={measured.days} status={status} />
              <Text style={styles.small}>
                {measured.days.length} days, {status === 'routing' ? '…' : formatDistance(measured.distance)} in total
              </Text>
            </>
          ) : enough ? (
            <Stats
              compact
              items={[
                ['Distance', status === 'routing' ? '…' : formatDistance(measured.distance)],
                ['Ascent', done ? formatHeight(measured.ascent) : '…'],
                ['Descent', done ? formatHeight(measured.descent) : '…'],
                ['Time', done ? formatDuration(walkingTimeMs(measured.distance, measured.ascent, measured.descent)) : '…'],
              ]}
            />
          ) : (
            <Text style={styles.text}>
              {waypoints.length === 0 ? 'Tap the map where you want to start.' : 'Tap where you want to go next.'}
            </Text>
          )}
        </View>
        {corner}
      </View>
      {enough && <WaySummary compact days={route.paths} routing={status === 'routing'} />}
      {dayEnded && <Text style={styles.small}>The day ends here. Tap the map to plan the next one.</Text>}
      {waypoints.length > 2 && overnight.length === 0 && (
        <Text style={styles.small}>More than one day? Tap any point to stay overnight there.</Text>
      )}
      {enough && problem && <Text style={styles.small}>{problem}</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={styles.text}>Follow trails</Text>
        <OnOff label="Follow trails" value={followTrails} onChange={(on) => store.setSetting('followTrails', on ? 'on' : 'off')} />
        <View style={{ flex: 1 }} />
        <Button
          title={dayEnded ? 'Continue day' : 'End day'}
          icon="moon-outline"
          disabled={!enough}
          onPress={() => update(toggleOvernight(plan, last))}
        />
      </View>
      <View style={styles.buttons}>
        <Button title={Platform.OS === 'web' ? 'Save route' : 'Save'} kind="primary" disabled={!enough || status === 'routing'} onPress={save} />
        <Button title="Undo" disabled={waypoints.length === 0} onPress={() => update(undo(plan))} />
        <Button title="Loop" disabled={!enough} onPress={() => update({ overnight, waypoints: [...waypoints, waypoints[0]] })} />
        <Button title="Cancel" onPress={cancel} />
      </View>
    </View>
  );
}
