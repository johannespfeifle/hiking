import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, ScrollView, View } from 'react-native';
import { Text } from '../components/Text';
import { attempt, Button, Row, styles } from '../components/ui';
import { store } from '../data';
import { isSaved, NEAR, onlyNew, type GooglePlace } from '../lib/googleMaps';
import { pickGoogleExport } from '../services/files';
import { findPlace } from '../services/search';

type Spot = { lat: number; lng: number };
interface Found { total: number; ready: GooglePlace[]; unclear: GooglePlace[] }

const SERVICE = Platform.OS === 'web' ? 'OpenStreetMap' : 'the search of your phone (Apple or Google)';
const count = (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Brings saved places over from Google Maps. */
export default function ImportScreen() {
  const [found, setFound] = useState<Found | null>(null);
  const [saved, setSaved] = useState(0);
  const [progress, setProgress] = useState<string | null>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const choose = () =>
    attempt('Import failed', async () => {
      const all = await pickGoogleExport();
      if (!all) return;
      if (all.length === 0) throw new Error('No saved places were found in this file. Choose the ZIP from Google Takeout, or a CSV or JSON file out of it.');
      const fresh = onlyNew(all, store.places());
      setSaved(0);
      setFound({ total: all.length, ready: fresh.filter((p) => p.at), unclear: fresh.filter((p) => !p.at) });
    });

  const add = (places: { place: GooglePlace; at: Spot }[]) =>
    store.addPlaces(places.map(({ place, at }) => ({ list: place.list, name: place.name, note: place.note, ...at })));

  const saveReady = (f: Found) =>
    attempt('Could not save the places', () => {
      add(f.ready.map((place) => ({ place, at: place.at! })));
      setSaved(saved + f.ready.length);
      setFound({ ...f, ready: [] });
    });

  // One question a second, which is the most that the search of OpenStreetMap allows.
  const lookUp = (f: Found) =>
    attempt('The search stopped', async () => {
      const todo = f.unclear.filter((p) => p.near && p.name);
      const hits: { place: GooglePlace; at: Spot }[] = [];
      try {
        for (const [i, place] of todo.entries()) {
          if (!open.current) break;
          setProgress(`Looking up ${i + 1} of ${todo.length}…`);
          const at = await findPlace(place.name, { ...place.near!, within: NEAR });
          if (at) hits.push({ place, at });
          if (i < todo.length - 1) await wait(1100);
        }
      } finally {
        // Keep what was found, even if the connection broke or the page was closed.
        const fresh = hits.filter(({ place, at }) => !isSaved({ ...place, at }, store.places()));
        if (fresh.length > 0) add(fresh);
        const done = new Set(hits.map((h) => h.place));
        setSaved((n) => n + fresh.length);
        setFound({ ...f, unclear: f.unclear.filter((p) => !done.has(p)) });
        setProgress(null);
      }
    });

  const searchable = found?.unclear.filter((p) => p.near && p.name).length ?? 0;
  const known = found ? found.total - found.ready.length - found.unclear.length - saved : 0;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.text}>
        1. Open takeout.google.com and tap &quot;Deselect all&quot;.{'\n'}
        2. Select &quot;Saved&quot; and &quot;Maps (your places)&quot;, then create the export.{'\n'}
        3. Google sends an email with a ZIP file. Download it and choose it here.
      </Text>
      <View style={styles.buttons}>
        <Button title="Choose the file" icon="document-outline" kind={found ? 'plain' : 'primary'} disabled={!!progress} onPress={choose} />
        <Button title="Open Google Takeout" icon="open-outline" onPress={() => attempt('Could not open the page', () => Linking.openURL('https://takeout.google.com'))} />
      </View>
      <Text style={styles.small}>The file is read on this device and not sent anywhere. Places you already have are skipped.</Text>

      {found && (
        <>
          <Text style={styles.heading}>{count(found.total)} in the file</Text>
          {saved > 0 && <Text style={styles.text}>{count(saved)} saved.</Text>}
          {known > 0 && <Text style={styles.text}>{count(known)} skipped, because you already have them or they are in the file twice.</Text>}
          {found.ready.length > 0 && (
            <Button title={`Save ${count(found.ready.length)}`} kind="primary" disabled={!!progress} onPress={() => saveReady(found)} />
          )}
          {found.unclear.length > 0 && (
            <>
              <Text style={styles.heading}>{count(found.unclear.length)} without a location</Text>
              <Text style={styles.text}>
                Google leaves the location out of most lists.
                {searchable > 0 && ` For ${searchable} of them the file says roughly where they are, so their names can be looked up there. This sends the names and rough positions to ${SERVICE}, and the result can be wrong, so check it on the map.`}
              </Text>
              {searchable > 0 && (
                <Button title={progress ?? `Look up and save ${count(searchable)}`} icon="search-outline" disabled={!!progress} onPress={() => lookUp(found)} />
              )}
              <Text style={styles.small}>Tap a place to see it in Google Maps. Then press and hold the spot on the map here to save it.</Text>
              <View>
                {found.unclear.slice(0, 200).map((p, i) => (
                  <Row
                    key={i}
                    title={p.name || 'No name'}
                    detail={p.list}
                    onPress={() => attempt('Could not open the link', () => Linking.openURL(p.url))}
                  />
                ))}
              </View>
              {found.unclear.length > 200 && <Text style={styles.small}>And {found.unclear.length - 200} more.</Text>}
            </>
          )}
          {saved > 0 && <Button title="See your places" onPress={() => router.dismissTo('/places')} />}
        </>
      )}
    </ScrollView>
  );
}
