import { router } from 'expo-router';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Alert } from './alert';
import { Text } from './Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../data';
import { formatDistance, formatHeight, formatPace, formatSpeed, formatTime, paceText, speedText, walkedText } from '../lib/format';
import { SPORT_NAMES, SPORTS, toSport } from '../lib/sports';
import { hikeStats, lately, topSpeed, type HikeStats } from '../lib/track';
import { advance, ahead, compass, nextBend, paceOf, placesAhead, placesNear, timeLeft, type NavLine } from '../lib/nav';
import { sunset } from '../lib/sun';
import type { Hike, Sport, TrackPoint } from '../lib/types';
import { getMap, setMap, showRecording } from '../services/mapState';
import { getNavigation, setNavigation } from '../services/navigation';
import { changeable, changeRoute } from '../services/walk';
import { allowNotifications, canNotify } from '../services/notify';
import { batteryUse, changeSport, finishHike, pauseHike, resumeHike, updateGps } from '../services/recording';
import { PULL } from '../services/useSheet';
import { useVisible } from '../services/useVisible';
import { useSwipe, WindowTitle } from './Menu';
import { attempt, Button, Choice, colors, Stats, STRONG, styles } from './ui';

type Props = { hike: Hike; points: TrackPoint[] };

/**
 * One clock for the banner and the numbers, so that both change at once and the screen is redrawn once. Only minutes are
 * shown, so it ticks rarely.
 */
let time = Date.now();
let timer: ReturnType<typeof setInterval> | undefined;
const watchers = new Set<() => void>();
const tick = () => {
  time = Date.now();
  watchers.forEach((l) => l());
};
function watchClock(onTick: () => void) {
  if (watchers.size === 0) {
    time = Date.now();
    timer = setInterval(tick, 20_000);
  }
  watchers.add(onTick);
  return () => {
    watchers.delete(onTick);
    if (watchers.size === 0) clearInterval(timer);
  };
}
const stopped = () => () => {};
const useNow = (running: boolean) => useSyncExternalStore(running ? watchClock : stopped, () => time);

/** The banner and the numbers ask for the same points, so they are only added up once. */
type Numbers = HikeStats & { sport: Sport; /** In m/s, and only for a ride. */ top: number };
const known = new WeakMap<TrackPoint[], Numbers>();
function statsOf(points: TrackPoint[], sport: Sport): Numbers {
  const old = known.get(points);
  if (old?.sport === sport) return old;
  const stats = { ...hikeStats(points, false, sport), sport, top: sport === 'ride' ? topSpeed(points) : 0 };
  known.set(points, stats);
  return stats;
}

/** How fast the person is, in the way that is usual for the sport. */
function speeds(stats: Numbers, points: TrackPoint[], now: number): [string, string][] {
  const recent = lately(points, now);
  const speed = recent && recent.distance / (recent.ms / 1000);
  if (stats.sport === 'run') return [['Pace now', speed ? paceText(speed) : '–'], ['Average pace', formatPace(stats.distance, stats.movingMs)]];
  const average: [string, string] = ['Average', formatSpeed(stats.distance, stats.movingMs)];
  if (stats.sport === 'hike') return [average];
  return [['Speed now', speed ? speedText(speed) : '–'], average, ['Highest speed', stats.top ? speedText(stats.top) : '–']];
}

function useRecording({ hike, points }: Props) {
  const recording = hike.status === 'recording';
  const visible = useVisible();
  const now = useNow(recording && visible);
  const sport = toSport(hike.sport);
  const stats = statsOf(points, sport);

  const last = points.at(-1);
  const latest = Math.max(now, last?.t ?? 0);
  const active = hike.activeMs + (recording ? Math.max(0, latest - hike.segmentStartedAt) : 0);
  const waiting = recording && !points.some((p) => p.segment === hike.segment);
  const guide = useGuide(last, stats, latest);
  return {
    guide,
    /** What the banner always shows. */
    basics: walkedText({ time: active, distance: stats.distance, up: stats.ascent }, guide?.total ? { ...guide.total, time: active + guide.total.left } : null),
    /** What matters right now, or null. */
    note: !recording ? 'Paused' : guide ? guide.headline : waiting ? 'Waiting for GPS…' : null,
    title: guide?.nav.name ?? 'Recording',
    /** What the banner does not show. */
    more: [
      ...speeds(stats, points, latest),
      ['Ascent', formatHeight(stats.ascent)],
      ['Descent', formatHeight(stats.descent)],
      ['Altitude', formatHeight(points.findLast((p) => p.ele !== null)?.ele ?? null)],
      // So that a bad signal is noticed on the way, and not afterwards.
      ['GPS exact to', last?.accuracy == null ? '–' : `${Math.round(last.accuracy)} m`],
    ] as [string, string][],
  };
}

/** The saved places next to the route. Looked up once per route instead of at every GPS point. */
function usePlacesNear(line: NavLine | undefined) {
  const places = useStore((s) => s.places());
  return useMemo(() => (line ? placesNear(line, places) : []), [line, places]);
}

/** Everything about the route that is being followed, or null. */
function useGuide(last: TrackPoint | undefined, stats: Numbers, now: number) {
  // Another object as soon as the route was changed.
  const nav = useStore(() => getNavigation());
  const near = usePlacesNear(nav?.line);
  if (!nav) return null;
  const { line } = nav;
  // Until the first new position arrives, start from the last known point.
  const state = nav.state.joined || !last ? nav.state : advance(line, nav.state, { ...last, accuracy: null }).state;
  const { progress } = state;
  const rest = ahead(line, progress);
  const left = state.arrived ? 0 : timeLeft(line, progress, paceOf(stats, stats.sport), stats.sport);
  const arrival = now + left;
  const end = line.points[line.points.length - 1];
  const dark = sunset(now, end.lat, end.lng);
  const bend = nextBend(line, progress);
  const [next] = placesAhead(line, progress, near);
  const soon = ahead(line, progress, progress + 1000);

  let headline = bend && bend.distance < 300 ? `Bend ${bend.text} in ${formatDistance(bend.distance)}` : 'On the route';
  if (state.arrived) headline = 'You have arrived';
  else if (!last) headline = 'Waiting for GPS…';
  else if (!state.joined) headline = `Start is ${formatDistance(state.offset)} to the ${compass(state.back)}`;
  else if (state.off) headline = `Off the route: ${formatDistance(state.offset)} to the ${compass(state.back)}`;

  const notes: string[] = [];
  // The arrival has no breaks in it, but most people take some.
  if (!state.arrived && dark !== null && arrival + left / 4 > dark - 30 * 60000 && now < dark) {
    notes.push(`Sunset is at ${formatTime(dark)}. With breaks, you may arrive in the dark.`);
  }
  if (!state.arrived && rest.distance > 1000 && soon.up !== null && soon.down !== null) {
    notes.push(`Next km: ${formatHeight(soon.up)} up, ${formatHeight(soon.down)} down`);
  }
  if (next && !state.arrived) notes.push(`${next.place.name} in ${formatDistance(next.distance)}`);
  const items: [string, string][] = [
    ['To go', formatDistance(rest.distance)],
    ['Climb left', formatHeight(rest.up)],
    ['Arrival', state.arrived ? '–' : formatTime(arrival)],
  ];
  const whole = ahead(line, 0);
  /** Of the route. The way back has no plan to compare with. `left` is the time it still takes. */
  const total = nav.target.type === 'route' ? { distance: whole.distance, up: whole.up, left } : null;
  return { nav, headline, warning: state.off, notes, items, total };
}

/** False if notifications are off. Checked again whenever the person comes back, for example from the settings. */
function useAlerts(following: boolean): boolean {
  const visible = useVisible();
  const [on, setOn] = useState(true);
  useEffect(() => {
    if (!visible || !following) return;
    let stopped = false;
    canNotify()
      .catch(() => false)
      .then((granted) => {
        if (!stopped) setOn(granted);
      });
    return () => {
      stopped = true;
    };
  }, [visible, following]);
  return on;
}

const endRoute = () =>
  attempt('Could not end the route', async () => {
    setNavigation(null);
    await updateGps();
  });

function Controls({ hike }: { hike: Hike }) {
  const [busy, setBusy] = useState(false);
  const run = async (title: string, action: () => Promise<void>) => {
    setBusy(true);
    await attempt(title, action);
    setBusy(false);
  };
  const finish = () =>
    Alert.alert(`Finish this ${SPORTS[toSport(hike.sport)].name.toLowerCase()}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Finish',
        onPress: () =>
          run('Could not finish', async () => {
            await finishHike(hike.id);
            setMap({ follow: false }); // Otherwise GPS would stay on for the map.
            router.push(`/hike/${hike.id}`);
          }),
      },
    ]);
  return (
    <>
      {hike.status === 'recording' ? (
        <Button title="Pause" large disabled={busy} onPress={() => run('Could not pause', () => pauseHike(hike.id))} />
      ) : (
        <Button title="Resume" large kind="primary" disabled={busy} onPress={() => run('Could not resume', () => resumeHike(hike.id))} />
      )}
      <Button title="Finish" large disabled={busy} onPress={finish} />
    </>
  );
}

/** What to do with the route: change it or plan one, and end it or go back. */
function GuideButtons({ hike, points, following }: Props & { following: boolean }) {
  const goBack = () =>
    attempt('Could not start the way back', async () => {
      if (points.length < 2) throw new Error('Not enough of your track is recorded yet.');
      setNavigation({ type: 'back', id: hike.id, until: points.at(-1)!.id });
      await allowNotifications();
      await updateGps();
    });
  const change = () => {
    const from = getMap().here ?? points.at(-1);
    changeRoute(from ? [from.lng, from.lat] : null);
  };
  return (
    <>
      <Button title={changeable() ? 'Change route' : 'Plan a route'} onPress={change} />
      {following ? <Button title="End route" onPress={endRoute} /> : <Button title="Guide me back" onPress={goBack} />}
    </>
  );
}

const AlertsOff = () => (
  <View style={{ borderWidth: 2, borderColor: colors.text, borderRadius: 10, padding: 12, gap: 10 }}>
    <Text style={styles.text}>
      Notifications are off, so your phone cannot alert you if you leave the route. Look at this screen now and then, or
      allow them.
    </Text>
    <Button
      title="Allow in the settings"
      onPress={() => attempt('Could not open the settings', () => Linking.openSettings())}
    />
  </View>
);

/** What matters most, in a slim line on top of the menu. It stays there as long as the hike lasts. */
export function RecordBanner({ open, onPress, ...props }: Props & { open: boolean; onPress: () => void }) {
  const { basics, note, guide } = useRecording(props);
  const alerts = useAlerts(guide !== null);
  const swipe = useSwipe(() => !open && onPress(), () => open && onPress());
  // Who left the route has to know that first.
  const text = guide && !guide.warning && !alerts && !open ? 'Notifications are off. Tap here for more.' : note;
  return (
    <View {...swipe} style={{ backgroundColor: colors.raised }}>
      <Pressable
        accessibilityLabel="Show the recording"
        accessibilityRole="button"
        aria-expanded={open}
        onPress={onPress}
        style={{ paddingHorizontal: 10, paddingVertical: 7, gap: 2 }}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', columnGap: 8 }}>
          {basics.map((value, i) => (
            <Text key={i} style={[styles.value, local.red]}>{value}</Text>
          ))}
        </View>
        {text && (
          <Text accessibilityLiveRegion="polite" style={[styles.text, local.red, guide?.warning && local.warning]} numberOfLines={2}>
            {text}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

/** Black screen with only the numbers. The map is not loaded at all while this is shown. `room` is what the banner and the menu below need. */
export function RecordScreen({ room, ...props }: Props & { room: number }) {
  const insets = useSafeAreaInsets();
  const { title, more, guide } = useRecording(props);
  const { hike, points } = props;
  const alerts = useAlerts(guide !== null);
  // It changes rarely, and every new point draws this again anyway.
  const perHour = batteryUse(hike.id);

  return (
    <ScrollView
      style={styles.screen}
      // Pulled down like a window, it makes room for the map.
      onScrollEndDrag={(e) => e.nativeEvent.contentOffset.y < -PULL && showRecording()}
      contentContainerStyle={{ flexGrow: 1, padding: 20, paddingTop: insets.top + 10, paddingBottom: room + 20, gap: 20, justifyContent: 'space-between' }}
    >
      <View style={{ gap: 16 }}>
        <WindowTitle title={title} />
        <Choice
          titles={SPORT_NAMES}
          value={toSport(hike.sport)}
          onChange={(sport) => void attempt('Could not change the sport', () => changeSport(sport))}
        />
        {!!guide?.notes.length && (
          <View style={{ gap: 6 }}>
            {guide.notes.map((n) => <Text key={n} style={styles.text}>{n}</Text>)}
          </View>
        )}
        {guide && <Stats items={guide.items} />}
        <Stats items={perHour === null ? more : [...more, ['Battery per hour', `${perHour.toFixed(0)} %`]]} />
      </View>
      <View style={{ gap: 12 }}>
        {guide && !alerts && <AlertsOff />}
        <Text style={styles.small}>
          {guide && alerts && guide.nav.line.guessed.slice(1).includes(false)
            ? 'You can lock your phone. It alerts you if you leave the route.'
            : 'You can lock your phone. Recording continues.'}
          {' '}Airplane mode saves the most battery. GPS still works, but calls to you do not arrive.
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Controls hike={hike} />
        </View>
        <View style={styles.buttons}>
          <GuideButtons hike={hike} points={points} following={!!guide} />
        </View>
      </View>
    </ScrollView>
  );
}

const local = StyleSheet.create({
  red: { color: colors.record, textAlign: 'center' },
  /** The person left the route. Not red like the rest, so that it stands out. */
  warning: { color: colors.text, fontWeight: STRONG, borderWidth: 2, borderColor: colors.text, borderRadius: 10, padding: 6, marginTop: 2 },
});
