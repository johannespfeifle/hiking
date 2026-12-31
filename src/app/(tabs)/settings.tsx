import { useState } from 'react';
import { router } from 'expo-router';
import { Platform, View } from 'react-native';
import { Alert } from '../../components/alert';
import { Page } from '../../components/Page';
import { Text } from '../../components/Text';
import { Appearance } from '../../components/Appearance';
import { AboutMaps, MapChoice } from '../../components/LayersPanel';
import { attempt, Button, Choice, More, Section, styles, Toggle } from '../../components/ui';
import { store, useStore } from '../../data';
import { sealProblem } from '../../data/db';
import { exportBackup, importBackup } from '../../services/files';
import { GPS_MODES, toGpsMode, type GpsMode } from '../../services/gpsModes';
import { isDim } from '../../services/mapStyles';
import { removeMap, useSavedMaps } from '../../services/offlineMaps';
import { canRecord, updateGps } from '../../services/recording';

const setOnOff = (key: string) => (on: boolean) => store.setSetting(key, on ? 'on' : 'off');
const GPS_NAMES = Object.fromEntries(Object.entries(GPS_MODES).map(([key, { name }]) => [key, name])) as Record<GpsMode, string>;
const device = Platform.OS === 'web' ? 'browser' : 'phone';

export default function Settings() {
  const dim = isDim(useStore((s) => s.getSetting('dimMap')));
  const gps = toGpsMode(useStore((s) => s.getSetting('gps')));
  const autoSaver = useStore((s) => s.getSetting('autoSaver')) !== 'off';
  const restSaver = useStore((s) => s.getSetting('restSaver')) !== 'off';
  const maps = useSavedMaps();
  const [busy, setBusy] = useState(false);

  const run = async (title: string, action: () => Promise<unknown>) => {
    setBusy(true);
    await attempt(title, action);
    setBusy(false);
  };

  const restore = () =>
    Alert.alert('Import a backup?', 'Entries that are also in the backup are replaced by the version in the backup. Everything else stays.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Choose file',
        onPress: () =>
          run('Import failed', async () => {
            if (await importBackup()) Alert.alert('Backup imported');
          }),
      },
    ]);

  return (
    <Page>
      <MapChoice />
      <Toggle label="Dim the map" detail="For the dark. In daylight, a bright map needs less screen brightness." value={dim} onChange={setOnOff('dimMap')} />
      <Appearance />
      {maps.length > 0 && (
        <Section title={`Maps saved on this ${device}`}>
          {maps.map((m) => (
            <View key={m.routeId} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[styles.text, { flex: 1 }]} numberOfLines={1}>{m.name}</Text>
              <Text style={styles.small}>{m.percent < 100 ? `${m.percent} %` : `${(m.bytes / 1e6).toFixed(0)} MB`}</Text>
              <Button title="Remove" onPress={() => attempt('Could not remove the map', () => removeMap(m.routeId))} />
            </View>
          ))}
        </Section>
      )}

      {canRecord && (
        <Section title="GPS while recording">
          <Choice
            titles={GPS_NAMES}
            value={gps}
            onChange={(key) => {
              store.setSetting('gps', key);
              void attempt('Could not change GPS', updateGps);
            }}
          />
          <Text style={styles.small}>{GPS_MODES[gps].text}</Text>
          {Platform.OS === 'ios' && (
            <View>
              <Toggle
                label="Saver at 20 % battery"
                detail="The recording may last longer then, but the track is rough, with gaps of some minutes."
                value={autoSaver}
                onChange={setOnOff('autoSaver')}
              />
              <Toggle
                label="GPS off while you stand still"
                detail='Saves battery. A few steps turn it on again, so the track stays exact. Needs the permission "Motion & Fitness", otherwise GPS stays on.'
                value={restSaver}
                onChange={setOnOff('restSaver')}
              />
            </View>
          )}
          <Text style={styles.small}>
            The screen uses the most power, so lock your phone while you walk. Save the map of a route before you leave,
            then airplane mode saves even more. GPS works in airplane mode, but calls to you do not arrive.
          </Text>
        </Section>
      )}

      <Section title="Your data">
        <View style={styles.buttons}>
          <Button title="Sync with another device" onPress={() => router.push('/sync')} />
          <Button title={busy ? 'Working…' : 'Export backup'} disabled={busy} onPress={() => run('Export failed', exportBackup)} />
          <Button title="Import backup" disabled={busy} onPress={restore} />
        </View>
        <Text style={styles.small}>
          It is only in this {device}{Platform.OS === 'web' ? ', at this web address. Clearing the browser data deletes it' : ''}. Export a
          backup regularly and keep it somewhere else, for example in iCloud Drive{Platform.OS === 'web' ? '' : ', and always before you change your phone'}.
        </Text>
        <Text style={styles.small}>
          {sealProblem === null ? `It is encrypted ${Platform.OS === 'web' ? 'in this browser' : 'on this phone'}. An exported backup is not.` : `It is not encrypted, because ${sealProblem}.`}
        </Text>
      </Section>

      <View>
        <AboutMaps />
        <More title="Privacy">
          <Text style={styles.small}>
            Places, routes, hikes and photos stay in this {device}, and on the devices you sync with. Map images that the {device} keeps are not encrypted. To show the map, the app loads map images and height data for
            the area you look at. If you search for a place on the map, the search text goes to OpenStreetMap{Platform.OS === 'web' ? '' : ', and if that finds nothing, to the search service of your phone (Apple or Google)'}. Looking up places from a Google Maps export sends their names and rough positions to OpenStreetMap. When you sync, ntfy.sh passes on the network addresses of both devices, encrypted. If you turn on public transport or Wikipedia, the area you look at and what you tap go to transitous.org or Wikipedia. Checking for closed trails sends the area around the route to geo.admin.ch. If you plan a route with &quot;Follow trails&quot;, the app loads the trails
            of that area and finds the way by itself. Where it has none, the points you tap go to brouter.de. Turn it off while planning to keep the way to yourself. To name a planned route or a finished hike, and some points of a route below its
            profile, the app asks geo.admin.ch what is there, or OpenStreetMap outside Switzerland. An open list of places loads the photo from above of each place in view, which tells the
            map service where it is.
          </Text>
        </More>
        <More title="Safety">
          <Text style={styles.small}>
            Planned routes come from OpenStreetMap data, which can be wrong or outdated, and ignore closures, snow and weather.
            They leave out via ferratas and paths known to be harder than SAC grade T3, but many paths have no grade. Straight
            sections do not follow any path. Always carry a second way to navigate.
          </Text>
        </More>
        <More title="Sources">
          <Text style={styles.small}>
            Maps: © OpenStreetMap contributors, SRTM, © OpenTopoMap (CC-BY-SA), OpenFreeMap, © OpenMapTiles, © swisstopo, ©
            ASTRA, © basemap.at (CC BY 4.0), © basemap.de / BKG (CC BY 4.0), © IGN. Satellite: © swisstopo, © basemap.at (CC BY 4.0), ©
            Autonome Provinz Bozen – Südtirol (CC BY 4.0), © IGN, © AGEA (CC BY 4.0), VersaTiles with the photos of many
            European countries and modified Copernicus Sentinel data (versatiles.org/sources). Trails: © Waymarked Trails (CC-BY-SA). Railway network: © OpenStreetMap contributors, Overture Maps. Routing: BRouter, with data of OpenStreetMap contributors (ODbL). Heights: © Mapterhorn (mapterhorn.com/attribution).
            Shading: Terrain Tiles on AWS Open Data, from Mapzen and others. Italian contour lines and rocks: TINITALY 1.1 by S. Tarquini and others, INGV (CC BY 4.0). French rocks: RGE ALTI © IGN.
          </Text>
        </More>
      </View>
    </Page>
  );
}
