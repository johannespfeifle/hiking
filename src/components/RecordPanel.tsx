import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { Alert } from './alert';
import { Text } from './Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../data';
import { formatDistance, formatDuration, formatHeight, formatTime } from '../lib/format';
import { hikeStats, type HikeStats } from '../lib/geo';
import { advance, ahead, compass, nextBend, paceOf, placesAhead, placesNear, timeLeft, type NavLine } from '../lib/nav';
import { sunset } from '../lib/sun';
import type { Hike, TrackPoint } from '../lib/types';
import { chooseView, setMap } from '../services/mapState';
import { getNavigation, setNavigation } from '../services/navigation';
import { allowNotifications, canNotify } from '../services/notify';
import { finishHike, pauseHike, resumeHike, updateGps } from '../services/recording';
import { useVisible } from '../services/useVisible';
import { MenuItem } from './Menu';
import { attempt, Button, colors, Stats, styles } from './ui';

type Props = { hike: Hike; points: TrackPoint[] };

function useRecording({ hike, points }: Props) {
  const recording = hike.status === 'recording';
  const visible = useVisible();
  const [now, setNow] = useState(() => Date.now());
  const stats = useMemo(() => hikeStats(points), [points]);

  // Shows minutes only, so that a resting screen is redrawn rarely instead of every second.
  useEffect(() => {
    if (!recording || !visible) return;
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, [recording, visible]);

  const last = points.at(-1);
  const latest = Math.max(now, last?.t ?? 0);
  const active = hike.activeMs + (recording ? Math.max(0, latest - hike.segmentStartedAt) : 0);
  const waiting = recording && !points.some((p) => p.segment === hike.segment);
  const guide = useGuide(last, stats, latest);
  const walked: [string, string][] = [
    ['Time', formatDuration(active)],
    ['Distance', formatDistance(stats.distance)],
    ['Ascent', formatHeight(stats.ascent)],
    ['Height', formatHeight(points.findLast((p) => p.ele !== null)?.ele ?? null)],
  ];
  return { title: recording ? (waiting ? 'Waiting for GPS…' : 'Recording') : 'Paused', walked, guide };
}

/** The saved places next to the route. Looked up once per route instead of at every GPS point. */
function usePlacesNear(line: NavLine | undefined) {
  const places = useStore((s) => s.places());
  return useMemo(() => (line ? placesNear(line, places) : []), [line, places]);
}

/** Everything about the route that is being followed, or null. */
function useGuide(last: TrackPoint | undefined, stats: HikeStats, now: number) {
  useStore((s) => s.getSetting('navigation'));
  const nav = getNavigation();
  const near = usePlacesNear(nav?.line);
  if (!nav) return null;
  const { line } = nav;
  // Until the first new position arrives, start from the last known point.
  const state = nav.state.joined || !last ? nav.state : advance(line, nav.state, { ...last, accuracy: null }).state;
  const { progress } = state;
  const rest = ahead(line, progress);
  const arrival = now + timeLeft(line, progress, paceOf(stats));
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
  if (!state.arrived && dark !== null && arrival > dark - 30 * 60000 && now < dark) {
    notes.push(`Sunset is at ${formatTime(dark)}. Expect to arrive in the dark or shortly before.`);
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
  return { nav, headline, warning: state.off, notes, items, arrival };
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
    Alert.alert('Finish this hike?', undefined, [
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
        <Button title="Pause" icon="pause" disabled={busy} onPress={() => run('Could not pause', () => pauseHike(hike.id))} />
      ) : (
        <Button title="Resume" icon="play" kind="primary" disabled={busy} onPress={() => run('Could not resume', () => resumeHike(hike.id))} />
      )}
      <Button title="Finish" icon="stop" disabled={busy} onPress={finish} />
    </>
  );
}

/** Everything around a route: the way back, the way home, and the end of it. */
function GuideButtons({ hike, points, guide }: Props & { guide: ReturnType<typeof useRecording>['guide'] }) {
  const goBack = () =>
    attempt('Could not start the way back', async () => {
      if (points.length < 2) throw new Error('Not enough of your track is recorded yet.');
      setNavigation({ type: 'back', id: hike.id, until: points.at(-1)!.id });
      await allowNotifications();
      await updateGps();
    });
  if (!guide) return <Button title="Guide me back" icon="return-up-back" onPress={goBack} />;
  const { target } = guide.nav;
  return (
    <>
      {target.type === 'route' && (
        <Button
          title="Trains and buses"
          icon="bus-outline"
          onPress={() =>
            router.push({
              pathname: '/transport',
              params: { route: target.id, day: String(target.day ?? ''), reverse: target.reverse ? '1' : '', way: 'home', at: String(Math.round(guide.arrival)) },
            })
          }
        />
      )}
      <Button title="End route" icon="close" onPress={endRoute} />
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
      icon="notifications-outline"
      onPress={() => attempt('Could not open the settings', () => Linking.openSettings())}
    />
  </View>
);

/** The recording below the map. */
export function RecordPanel(props: Props) {
  const { title, walked, guide } = useRecording(props);
  const alerts = useAlerts(guide !== null);
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={[styles.heading, { flex: 1 }]}>{guide ? guide.headline : title}</Text>
        <MenuItem label="Emergency" icon="medkit-outline" onPress={() => router.push('/emergency')} />
      </View>
      <Stats compact items={guide ? [...guide.items, walked[3]] : walked} />
      <View style={styles.buttons}>
        <Controls hike={props.hike} />
        <Button title="Hide map" icon="contrast-outline" onPress={() => chooseView(false)} />
        <GuideButtons {...props} guide={guide} />
      </View>
      {guide && !alerts && <AlertsOff />}
    </View>
  );
}

const Numbers = ({ items, size }: { items: [string, string][]; size: number }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 }}>
    {items.map(([label, value]) => (
      <View key={label} style={{ width: '50%' }}>
        <Text style={styles.statLabel}>{label}</Text>
        <Text style={[styles.value, { fontSize: size }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      </View>
    ))}
  </View>
);

/** Black screen with large numbers. The map is not loaded at all while this is shown. `menu` is the room for the menu below. */
export function RecordScreen({ menu, ...props }: Props & { menu: number }) {
  const insets = useSafeAreaInsets();
  const { title, walked, guide } = useRecording(props);
  const { hike, points } = props;
  const alerts = useAlerts(guide !== null);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ flexGrow: 1, padding: 20, paddingTop: insets.top + 12, paddingBottom: menu + 20, gap: 20, justifyContent: 'space-between' }}>
      <View style={{ gap: 16 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Button title="Show map" icon="map-outline" kind="primary" onPress={() => chooseView(true)} />
          <Button title="Emergency" icon="medkit-outline" onPress={() => router.push('/emergency')} />
        </View>
        <Text style={styles.heading} numberOfLines={2}>{guide ? guide.nav.name : title}</Text>
      </View>
      {guide && (
        <View style={{ gap: 6 }}>
          <Text
            accessibilityLiveRegion="polite"
            style={[
              { fontSize: 28, fontWeight: '700', color: colors.text },
              guide.warning && { borderWidth: 2, borderColor: colors.text, borderRadius: 10, padding: 12 },
            ]}
          >
            {guide.headline}
          </Text>
          {guide.notes.map((n) => <Text key={n} style={styles.text}>{n}</Text>)}
        </View>
      )}
      {guide && <Numbers items={guide.items} size={34} />}
      <Numbers items={walked} size={guide ? 24 : 40} />
      <View style={{ gap: 12 }}>
        {guide && !alerts && <AlertsOff />}
        <Text style={styles.small}>
          {guide && alerts ? 'You can lock your phone. It alerts you if you leave the route.' : 'You can lock your phone. Recording continues.'}
          {' '}Airplane mode saves the most battery. GPS still works, but calls to you do not arrive.
        </Text>
        <View style={styles.buttons}>
          <Controls hike={hike} />
          <GuideButtons hike={hike} points={points} guide={guide} />
        </View>
      </View>
    </ScrollView>
  );
}
