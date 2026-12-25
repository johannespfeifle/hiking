import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Page } from '../components/Page';
import { Text } from '../components/Text';
import { attempt, Button, colors, Row, styles } from '../components/ui';
import { store, useStore } from '../data';
import { sortOut, type Export, type Sorted } from '../lib/googleMaps';
import { findExactSpots, stopSpotSearch, useSpotSearch } from '../services/exactSpots';
import { pickGoogleExport } from '../services/files';

interface Found extends Sorted, Export { saved: boolean }

const count = (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`;
/** More rows would make the page slow. */
const MAX = 100;

function minutes(places: number) {
  // About a quarter are asked for twice, by a shorter name.
  const n = Math.ceil((places * 1.25 * 1.1) / 60);
  return `${n} ${n === 1 ? 'minute' : 'minutes'}`;
}

/** Brings saved places and their lists over from Google Maps. */
export default function ImportScreen() {
  const [found, setFound] = useState<Found | null>(null);
  const progress = useSpotSearch();
  const places = useStore((s) => s.places());
  const waiting = places.filter((p) => p.rough === 1);
  const missed = places.filter((p) => p.rough === 2);

  const choose = () =>
    attempt('Import failed', async () => {
      const all = await pickGoogleExport();
      if (!all) return;
      if (all.places.length + all.unread.length === 0) {
        throw new Error('No saved places were found in this file. Choose the ZIP from Google Takeout, or a CSV or JSON file out of it.');
      }
      const names = new Map(store.lists().map((l) => [l.id, l.name]));
      const saved = store.places().map((p) => ({ ...p, list: names.get(p.listId) ?? '' }));
      setFound({ ...sortOut(all.places, saved), ...all, saved: false });
    });

  const save = (f: Found) =>
    attempt('Could not save the places', () => {
      store.addPlaces(
        f.add.map(({ list, name, note, url, at, near }) => ({ list, name: name || 'Unnamed place', note, link: url || null, rough: at ? null : 1, ...(at ?? near)! })),
      );
      const before = new Map(store.places().map((p) => [p.id, p]));
      store.setSpots(f.fix.map(({ id, at }) => ({ id, from: before.get(id)!, at })));
      setFound({ ...f, saved: true });
    });

  const lists = [...new Set(found?.places.map((p) => p.list))];
  const rough = found?.add.filter((p) => !p.at).length ?? 0;
  const known = found ? found.places.length - found.add.length - found.fix.length - found.lost.length : 0;

  return (
    <Page>
      <Text style={styles.text}>
        1. Open takeout.google.com and tap &quot;Deselect all&quot;.{'\n'}
        2. Select both &quot;Saved&quot;, which are your lists, and &quot;Maps (your places)&quot;, which are your starred places. Then create the export.{'\n'}
        3. Google sends an email with a ZIP file. Download it and choose it here.
      </Text>
      <View style={styles.buttons}>
        <Button title="Choose the file" kind={found ? 'plain' : 'primary'} onPress={choose} />
        <Button title="Open Google Takeout" onPress={() => attempt('Could not open the page', () => Linking.openURL('https://takeout.google.com'))} />
      </View>
      <Text style={styles.small}>The file is read on this device and not sent anywhere. Places you already have in the same list are skipped.</Text>

      {found && (
        <>
          <Text style={styles.heading}>{count(found.places.length)} in {lists.length} {lists.length === 1 ? 'list' : 'lists'}</Text>
          <Text style={styles.small}>
            {lists.map((l) => `${l}: ${found.places.filter((p) => p.list === l).length}`).join('\n')}
          </Text>
          {found.unread.length > 0 && (
            <Text style={styles.text}>
              Left out, because the app finds no places in them: {found.unread.map((u) => `${u.list} (${u.rows} entries${u.site && ` with links to ${u.site}`})`).join(', ')}.
            </Text>
          )}
          {!found.places.some((p) => p.inList) && found.unread.length === 0 && (
            <View style={{ gap: 6, padding: 14, borderRadius: 16, backgroundColor: colors.fill }}>
              <Text style={styles.heading}>Your lists are not in this file</Text>
              <Text style={styles.text}>
                It only has starred places. Google exports the lists separately: create a new export, and select &quot;Saved&quot; there as well as &quot;Maps
                (your places)&quot;.
              </Text>
            </View>
          )}
          {known > 0 && <Text style={styles.text}>{count(known)} skipped, because you already have them or they are in a list twice.</Text>}
          {found.saved ? (
            <>
              <Text style={styles.text}>{count(found.add.length + found.fix.length)} saved.</Text>
              <View style={styles.buttons}>
                <Button title="See your places" onPress={() => router.dismissTo('/places')} />
              </View>
            </>
          ) : (
            <>
              {rough > 0 && (
                <Text style={styles.text}>
                  Google only gives the exact spot of starred places. {count(rough)} will be saved roughly where they are: mostly within a few hundred meters, but some
                  up to 3 km off. The map shows these pale.
                </Text>
              )}
              {found.add.length + found.fix.length > 0 && (
                <View style={styles.buttons}>
                  <Button title={`Save ${count(found.add.length + found.fix.length)}`} kind="primary" onPress={() => save(found)} />
                </View>
              )}
            </>
          )}
        </>
      )}

      {(waiting.length > 0 || missed.length > 0 || progress) && (
        <>
          <Text style={styles.heading}>{count(waiting.length + missed.length)} only roughly placed</Text>
          {progress ? (
            <>
              <Text style={styles.text}>
                Looked up {progress.done} of {progress.total}, {progress.found} found. You can use the app meanwhile. It goes on whenever the app is open.
              </Text>
              <View style={styles.buttons}>
                <Button title="Stop" onPress={stopSpotSearch} />
              </View>
            </>
          ) : (
            waiting.length > 0 && (
              <>
                <Text style={styles.text}>
                  OpenStreetMap knows the exact spot of many. This sends their names and rough positions there, one a second, so it takes about {minutes(waiting.length)}.
                  A result can be wrong, so check places that matter.
                </Text>
                <View style={styles.buttons}>
                  <Button title={`Find ${count(waiting.length)}`} kind={found && !found.saved ? 'plain' : 'primary'} onPress={() => attempt('The search stopped', findExactSpots)} />
                </View>
              </>
            )
          )}
          {missed.length > 0 && (
            <>
              <Text style={styles.text}>
                {count(missed.length)} not found. Open one to see it in Google Maps, then use &quot;Move on the map&quot; to put it in the right spot.
              </Text>
              <View>
                {missed.slice(0, MAX).map((p) => (
                  <Row key={p.id} title={p.name} detail={p.note} onPress={() => router.push(`/place/${p.id}`)} />
                ))}
              </View>
              {missed.length > MAX && <Text style={styles.small}>And {missed.length - MAX} more.</Text>}
            </>
          )}
        </>
      )}

      {found && found.lost.length > 0 && (
        <>
          <Text style={styles.heading}>{count(found.lost.length)} without a location</Text>
          <Text style={styles.text}>
            The file does not say where these are, so they are not saved. Tap one to see it in Google Maps. Then press and hold the spot on the map here to save it.
          </Text>
          <View>
            {found.lost.slice(0, MAX).map((p, i) => (
              <Row
                key={i}
                title={p.name || 'No name'}
                detail={p.list}
                onPress={() =>
                  attempt('Could not open the link', () =>
                    Linking.openURL(p.url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}`),
                  )
                }
              />
            ))}
          </View>
          {found.lost.length > MAX && <Text style={styles.small}>And {found.lost.length - MAX} more.</Text>}
        </>
      )}
    </Page>
  );
}
