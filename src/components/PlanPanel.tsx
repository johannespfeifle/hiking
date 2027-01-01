import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Alert } from './alert';
import { Text } from './Text';
import { store, useStore } from '../data';
import { keepHeights, toggleOvernight, undo, type PlanPoints } from '../lib/days';
import { formatDistance, formatDuration, formatHeight } from '../lib/format';
import { PLANNED_SPORTS, SPORT_NAMES, timeFor, toSport } from '../lib/sports';
import type { Sport } from '../lib/types';
import { getMap, setMap, showRecording, type MapState } from '../services/mapState';
import { nameToSave } from '../services/names';
import { isFollowed } from '../services/navigation';
import { canRecord } from '../services/recording';
import type { PlannedRoute } from '../services/usePlannedRoute';
import { usePointNames } from '../services/usePointNames';
import { walk, walkOn } from '../services/walk';
import { DayStrip } from './DayStrip';
import { MenuItem, WindowTitle } from './Menu';
import { Profile } from './Profile';
import { SheetScroll } from './Sheet';
import { Button, Choice, colors, Stats, styles, Toggle } from './ui';
import { GroundLegend, WayTypes } from './WaySummary';

type Plan = NonNullable<MapState['plan']>;

/** Asks before anything is lost. Points of a saved route were changed from its page, so that comes back. */
export function closePlan() {
  const { plan } = getMap();
  const close = () => {
    setMap({ plan: null });
    if (canRecord && store.activeHike()) showRecording();
    else if (plan?.routeId) router.push(`/route/${plan.routeId}`);
  };
  if (!plan?.waypoints.length) return close();
  Alert.alert('Discard this plan?', plan.routeId ? 'The saved route stays as it was.' : undefined, [
    { text: 'Keep planning', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: close },
  ]);
}

export const UndoItem = ({ plan }: { plan: Plan }) => (
  <MenuItem label="Undo" icon="arrow-undo-outline" onPress={() => setMap({ plan: { ...plan, ...undo(plan) } })} />
);

/** What to do next, or how long the way is. */
export function planText({ waypoints, sport }: Plan, { measured, status }: PlannedRoute): string {
  if (waypoints.length === 0) return 'Tap the map where you want to start.';
  if (waypoints.length === 1) return 'Tap where you want to go next.';
  if (status === 'routing') return '…';
  const time = status === 'done' ? `, about ${formatDuration(timeFor(toSport(sport), measured.distance, measured.ascent, measured.descent))}` : '';
  return formatDistance(measured.distance) + time;
}

/** It fills its window. The buttons stay in view while the rest scrolls. */
export function PlanPanel({ plan, route, followTrails }: {
  plan: Plan;
  route: PlannedRoute;
  followTrails: boolean;
}) {
  const { waypoints, overnight, routeId } = plan;
  const sport = toSport(plan.sport);
  const last = waypoints.length - 1;
  const dayEnded = overnight.includes(last);
  const { measured, status, problem } = route;
  const enough = waypoints.length >= 2;
  const done = status === 'done';
  /** Without heights, only the ground is left to show. */
  const flat = done && measured.ascent === null;
  const marks = usePointNames({ line: measured.points, waypoints: enough ? waypoints : null, overnight, routeId: null, ready: done });

  /** The next plan begins with the same one. */
  const change = (to: Sport) => {
    store.setSetting('planSport', to);
    setMap({ plan: { ...plan, sport: to } });
  };
  const update = (next: PlanPoints) => setMap({ plan: { ...next, routeId, sport: plan.sport } });
  const multiDay = measured.days.length > 1;
  /** During a hike, a plan can be followed right away. */
  const walking = useStore((s) => canRecord && !!s.activeHike());
  const followed = walking && !!routeId && isFollowed(routeId);
  const saveRoute = () => {
    const old = routeId ? store.getRoute(routeId) : null;
    const base = { note: '', ...old, name: nameToSave(old, waypoints) };
    return store.saveRoute({ ...base, waypoints, overnight: overnight.filter((i) => i < last), sport, ...keepHeights(measured, plan, old) });
  };
  const follow = () => {
    const id = saveRoute();
    if (followed) walkOn(id);
    else walk({ type: 'route', id, day: null, reverse: false });
  };
  const save = () => {
    const id = saveRoute();
    setMap({ plan: null, shown: { type: 'route', id } });
    router.push(`/route/${id}`);
  };

  return (
    <View style={local.panel}>
      <View style={[styles.window, local.title]}>
        <WindowTitle title="Plan a route" corner={waypoints.length > 0 && <UndoItem plan={plan} />} onClose={closePlan} />
        <Choice wide titles={sport in PLANNED_SPORTS ? (PLANNED_SPORTS as typeof SPORT_NAMES) : SPORT_NAMES} value={sport} onChange={change} />
      </View>
      <SheetScroll style={local.panel} contentContainerStyle={local.content}>
        {enough && multiDay ? (
          <>
            <DayStrip days={measured.days} sport={sport} status={status} />
            <Text style={styles.small}>
              {measured.days.length} days, {status === 'routing' ? '…' : formatDistance(measured.distance)} in total
            </Text>
          </>
        ) : enough ? (
          <Stats
            items={[
              ['Distance', status === 'routing' ? '…' : formatDistance(measured.distance)],
              ['Ascent', done ? formatHeight(measured.ascent) : '…'],
              ['Descent', done ? formatHeight(measured.descent) : '…'],
              ['Time', done ? formatDuration(timeFor(sport, measured.distance, measured.ascent, measured.descent)) : '…'],
            ]}
          />
        ) : (
          <Text style={styles.text}>{planText(plan, route)}</Text>
        )}
        {enough && problem && <Text style={styles.small}>{problem}</Text>}
        {enough && (
          <>
            <Profile plan={{ routing: status === 'routing' }} points={measured.points} color={colors.route} marks={marks} height={flat ? 40 : 84} />
            <GroundLegend days={route.paths} routing={status === 'routing'} />
          </>
        )}
        {dayEnded && <Text style={styles.small}>The day ends here. Tap the map to plan the next one.</Text>}
        <Toggle label="Follow trails" value={followTrails} onChange={(on) => store.setSetting('followTrails', on ? 'on' : 'off')} />
        {enough && (
          <Text style={styles.small}>
            Hold a point to move it.{waypoints.length > 2 && overnight.length === 0 && ' More than one day? Tap any point to stay overnight there.'}
          </Text>
        )}
        {enough && <WayTypes days={route.paths} routing={status === 'routing'} />}
      </SheetScroll>
      {enough && (
        <View style={styles.footer}>
          <Button title="Loop" onPress={() => update({ ...plan, waypoints: [...waypoints, waypoints[0]] })} />
          <Button title={dayEnded ? 'Continue day' : 'End day'} onPress={() => update(toggleOvernight(plan, last))} />
          {!followed && <Button title="Save" kind={walking ? undefined : 'primary'} disabled={status === 'routing'} onPress={save} />}
          {walking && <Button title="Follow" kind="primary" disabled={status === 'routing'} onPress={follow} />}
        </View>
      )}
    </View>
  );
}

const local = StyleSheet.create({
  panel: { flexGrow: 1, flexShrink: 1 },
  title: { paddingBottom: 8, gap: 4 },
  content: { gap: 10, paddingHorizontal: 16, paddingBottom: 8 },
});
