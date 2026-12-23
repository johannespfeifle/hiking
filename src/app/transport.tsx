import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { Text } from '../components/Text';
import { attempt, Button, Choice, colors, Empty, Field, styles } from '../components/ui';
import { store, useStore } from '../data';
import { dayPoints } from '../lib/days';
import { formatDistance, formatDuration, formatTime } from '../lib/format';
import { walkingTimeMs } from '../lib/geo';
import { inSwitzerland, type Connection, type Stop } from '../lib/transit';
import { connections, stopsByName, stopsNear } from '../services/transit';

type Way = 'there' | 'home';
interface Result { stops: Stop[]; stop: string; found: Connection[]; loadedAt: number }

const HALF_HOUR = 30 * 60000;
const DAY = 24 * 3600000;

function tomorrowAt(hour: number): number {
  const d = new Date(Date.now() + DAY);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

/** Trains and buses to the start of a route, and home from its end. */
export default function Transport() {
  const params = useLocalSearchParams<{ route: string; day?: string; reverse?: string; way?: Way; at?: string }>();
  const route = useStore((s) => s.getRoute(params.route), params.route);
  const [way, setWay] = useState<Way>(params.way ?? 'there');
  const [times, setTimes] = useState(() => {
    const there = tomorrowAt(9);
    const walking = route ? walkingTimeMs(route.days[0].distance, route.days[0].ascent, route.days[0].descent) : 0;
    return { there, home: Number(params.at) || Math.ceil((there + walking * 1.25) / HALF_HOUR) * HALF_HOUR };
  });
  const home = useStore((s) => JSON.parse(s.getSetting('homeStop') ?? 'null') as { id: string; name: string } | null);
  const [query, setQuery] = useState('');
  const [choices, setChoices] = useState<Stop[] | null>(null);
  const [busy, setBusy] = useState(false);
  // The last answer stays on the phone, so it can be read again without signal.
  const cacheKey = `transport/${params.route}/${params.day ?? ''}/${params.reverse ?? ''}/${way}`;
  const result = useStore((s) => JSON.parse(s.getSetting(cacheKey) ?? 'null') as Result | null, cacheKey);

  if (!route) return <Empty title="Route not found" text="It may have been deleted." />;

  const day = params.day ? dayPoints(route.points, route.days)[Number(params.day)] : route.points;
  const atStart = (way === 'there') !== (params.reverse === '1');
  const spot = atStart ? day[0] : day[day.length - 1];
  const at = times[way];
  const shift = (ms: number) => setTimes({ ...times, [way]: at + ms });

  const run = async (title: string, action: () => Promise<void>) => {
    setBusy(true);
    await attempt(title, action);
    setBusy(false);
  };
  const findHome = () =>
    run('Search failed', async () => {
      const found = await stopsByName(query.trim());
      if (found.length === 0) throw new Error(`No stop called "${query.trim()}" was found.`);
      setChoices(found);
    });
  const search = (stopId?: string) =>
    run('No connections', async () => {
      const stops = stopId && result ? result.stops : await stopsNear(spot);
      if (stops.length === 0) throw new Error('No stop was found near this spot.');
      const wanted = stopId ?? stops.find((s) => s.id === result?.stop)?.id;
      let stop = '';
      let found: Connection[] = [];
      // Mountain buses often do not run in winter or on some days, so try the next stops as well.
      for (const id of stopId ? [stopId] : [...new Set([...(wanted ? [wanted] : []), ...stops.map((s) => s.id)])].slice(0, 3)) {
        const trip =
          way === 'there'
            ? await connections(home!.id, id, new Date(at), true)
            : await connections(id, home!.id, new Date(at), false);
        if (!stop || trip.length > 0) [stop, found] = [id, trip];
        if (trip.length > 0) break;
      }
      store.setSetting(cacheKey, JSON.stringify({ stops, stop, found, loadedAt: Date.now() } satisfies Result));
    });
  const openMaps = () =>
    attempt('Could not open maps', () => {
      const to = `${spot.lat.toFixed(5)},${spot.lng.toFixed(5)}`;
      const [from, target] = way === 'there' ? ['', to] : [to, home?.name ?? ''];
      return Linking.openURL(
        Platform.OS === 'ios'
          ? `https://maps.apple.com/?dirflg=r&saddr=${encodeURIComponent(from)}&daddr=${encodeURIComponent(target)}`
          : `https://www.google.com/maps/dir/?api=1&travelmode=transit&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(target)}`,
      );
    });

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['there', 'home'] as const).map((key) => (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: key === way }}
            onPress={() => setWay(key)}
            style={[styles.button, { flex: 1 }, key === way && { borderColor: colors.text }]}
          >
            <Text style={[styles.buttonText, { color: key === way ? colors.text : colors.muted }]}>
              {key === 'there' ? 'To the start' : 'Home from the end'}
            </Text>
          </Pressable>
        ))}
      </View>

      {home && !choices ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[styles.text, { flex: 1 }]}>{way === 'there' ? 'From' : 'To'} {home.name}</Text>
          <Button title="Change" onPress={() => setChoices([])} />
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <Field label="Your stop at home" value={query} onChangeText={setQuery} onSubmitEditing={findHome} returnKeyType="search" />
          <Button title="Find stop" icon="search" disabled={busy || !query.trim()} onPress={findHome} />
          {choices?.map((s) => (
            <Choice
              key={s.id}
              label={s.name}
              selected={s.id === home?.id}
              onPress={() => {
                store.setSetting('homeStop', JSON.stringify({ id: s.id, name: s.name }));
                setChoices(null);
              }}
            />
          ))}
        </View>
      )}

      <View style={{ gap: 8 }}>
        <Text style={styles.label}>{way === 'there' ? 'Arrive by' : 'Leave after'}</Text>
        <Text style={styles.value}>
          {new Date(at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}, {formatTime(at)}
        </Text>
        <View style={styles.buttons}>
          <Button title="− 1 day" onPress={() => shift(-DAY)} />
          <Button title="+ 1 day" onPress={() => shift(DAY)} />
          <Button title="− 30 min" onPress={() => shift(-HALF_HOUR)} />
          <Button title="+ 30 min" onPress={() => shift(HALF_HOUR)} />
        </View>
      </View>

      {inSwitzerland(spot) ? (
        <Button title={busy ? 'Loading…' : 'Find connections'} kind="primary" icon="bus-outline" disabled={busy || !home} onPress={() => search()} />
      ) : (
        <Text style={styles.text}>The built-in timetable only covers Switzerland. Elsewhere, use the maps app of your phone.</Text>
      )}
      <Button title="Open in the maps app" icon="open-outline" onPress={openMaps} />

      {result && (
        <>
          <Text style={styles.label}>{way === 'there' ? 'Stop near the start' : 'Stop near the end'}</Text>
          <View>
            {result.stops.map((s) => (
              <Choice
                key={s.id}
                label={s.name}
                detail={s.distance === null ? undefined : `${formatDistance(s.distance)} away in a straight line`}
                selected={s.id === result.stop}
                onPress={() => home && !busy && search(s.id)}
              />
            ))}
          </View>
          {result.found.length === 0 && <Text style={styles.text}>No connection around this time. Some buses only run in summer or on certain days. Try another stop or time.</Text>}
          {result.found.map((c, i) => <ConnectionRow key={i} connection={c} />)}
          <Text style={styles.small}>
            Loaded on {new Date(result.loadedAt).toLocaleDateString()} at {formatTime(result.loadedAt)}. Times can change. Source: transport.opendata.ch
          </Text>
        </>
      )}
    </ScrollView>
  );
}

function ConnectionRow({ connection: c }: { connection: Connection }) {
  const [open, setOpen] = useState(false);
  const rides = c.legs.filter((l) => l.line);
  const delay = rides[0]?.delay ?? 0;
  return (
    <View style={{ borderTopWidth: 1, borderColor: colors.line, paddingTop: 12, gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.value}>
            {formatTime(c.departure)} – {formatTime(c.arrival)}{delay > 0 ? `  +${delay} min` : ''}
          </Text>
          <Text style={styles.rowDetail}>
            {formatDuration(c.arrival - c.departure)}, {rides.map((l) => l.line).join(', ')}
          </Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
      </Pressable>
      {open && c.legs.map((l, i) => (
        <Text key={i} style={styles.text}>
          {l.line
            ? `${formatTime(l.departure)} ${l.from}${l.platform ? `, platform ${l.platform}` : ''}\n${l.line}${l.towards ? ` towards ${l.towards}` : ''}\n${formatTime(l.arrival)} ${l.to}`
            : `Walk to ${l.to}`}
        </Text>
      ))}
    </View>
  );
}
