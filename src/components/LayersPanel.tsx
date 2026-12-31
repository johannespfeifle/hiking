import { Image, Pressable, StyleSheet, View } from 'react-native';
import { store, useStore } from '../data';
import { LANGUAGES } from '../lib/wikipedia';
import { BASEMAPS, OVERLAYS, overlaySetting, toBasemap, type Basemap, type Overlay } from '../services/mapStyles';
import { LINES, useLineSetting, type LineSetting } from '../services/useSavedLines';
import { showStops, useStopsSetting } from '../services/useStops';
import { setWikipediaLanguage, showWikipedia, useWikipediaSetting } from '../services/useArticles';
import { Text } from './Text';
import { Choice, colors, More, Section, styles, Toggle } from './ui';

const STOPS = { name: 'Public transport', about: 'Tap a stop for its departures and lines. Zoom out for the railway network.' };
const ARTICLES = { name: 'Wikipedia', about: 'History and sights. Tap a dot to read about it.' };

/** A small piece of each map, in the order they are shown. The one of OpenTopoMap is drawn like it. */
/** Short names, because five have to fit in a line. */
const PICTURES: [map: Basemap, short: string, picture: number][] = [
  ['hiking', 'Hiking', require('../../assets/maps/hiking.jpg')],
  ['black', 'Black', require('../../assets/maps/black.jpg')],
  ['satellite', 'Satellite', require('../../assets/maps/satellite.jpg')],
  ['street', 'Street', require('../../assets/maps/street.jpg')],
  ['topo', 'OpenTopo', require('../../assets/maps/topo.jpg')],
  ['swiss', 'Swiss', require('../../assets/maps/swiss.jpg')],
  ['austria', 'Austria', require('../../assets/maps/austria.jpg')],
  ['germany', 'Germany', require('../../assets/maps/germany.jpg')],
  ['france', 'France', require('../../assets/maps/france.jpg')],
];

function MapPicture({ map, short, picture, on, onPress }: { map: Basemap; short: string; picture: number; on: boolean; onPress: () => void }) {
  const { name } = BASEMAPS[map];
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={name.startsWith(short) ? name : `${short}, ${name}`}
      aria-checked={on}
      onPress={onPress}
      style={({ pressed }) => [local.map, pressed && { opacity: 0.6 }]}
    >
      <View style={[local.frame, on && local.chosen]}>
        <Image source={picture} accessible={false} resizeMode="cover" style={local.picture} />
      </View>
      <Text numberOfLines={1} style={[styles.small, local.name, on && { color: colors.text }]}>{short}</Text>
    </Pressable>
  );
}

const onOff = (on: boolean) => (on ? 'on' : 'off');

/** The map and what lies on top of it. Also in a window of its own while planning. */
export function MapChoice() {
  const basemap = toBasemap(useStore((s) => s.getSetting('basemap')));
  const on = useStore((s) => (Object.keys(OVERLAYS) as Overlay[]).filter((key) => s.getSetting(overlaySetting(key)) === 'on'));
  const lines = { plannedOnMap: useLineSetting('plannedOnMap'), walkedOnMap: useLineSetting('walkedOnMap') };
  const stops = useStopsSetting();
  const wikipedia = useWikipediaSetting();
  return (
    <>
      <Section title="Map">
        <View role="radiogroup" aria-label="Map" style={local.maps}>
          {PICTURES.map(([map, short, picture]) => (
            <MapPicture key={map} map={map} short={short} picture={picture} on={map === basemap} onPress={() => store.setSetting('basemap', map)} />
          ))}
        </View>
      </Section>
      <Section title="Layers">
        <View>
          {(Object.keys(LINES) as LineSetting[]).map((key) => (
            <Toggle key={key} label={LINES[key].name} value={lines[key]} onChange={(v) => store.setSetting(key, onOff(v))} />
          ))}
          {(Object.keys(OVERLAYS) as Overlay[]).map((key) => (
            <Toggle key={key} label={OVERLAYS[key].name} value={on.includes(key)} onChange={(v) => store.setSetting(overlaySetting(key), onOff(v))} />
          ))}
          <Toggle label={STOPS.name} value={stops} onChange={showStops} />
          <Toggle label={ARTICLES.name} value={wikipedia.on} onChange={showWikipedia} />
        </View>
        {wikipedia.on && (
          <>
            <Choice titles={LANGUAGES} value={wikipedia.language} onChange={setWikipediaLanguage} />
            <Text style={styles.small}>The language of the area usually has the most places.</Text>
          </>
        )}
      </Section>
    </>
  );
}

/** What each of them shows. */
export function AboutMaps() {
  const all = [...PICTURES.map(([map]) => BASEMAPS[map]), ...Object.values(LINES), ...Object.values(OVERLAYS), STOPS, ARTICLES];
  return (
    <More title="About the maps and layers">
      {all.map(({ name, about }) => (
        <Text key={name} style={styles.small}><Text style={{ color: colors.text }}>{name}</Text>: {about.replace(/\.?$/, '.')}</Text>
      ))}
    </More>
  );
}

const local = StyleSheet.create({
  /** Five in a line, a bit wider than the page, so that the outer ones end where the text does. */
  maps: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3, rowGap: 6 },
  map: { width: '20%', alignItems: 'stretch', paddingHorizontal: 1, gap: 2 },
  /** The ring needs its room also around the others. */
  frame: { padding: 2, borderWidth: 2, borderRadius: 12, borderColor: 'transparent' },
  chosen: { borderColor: colors.route },
  picture: { width: '100%', height: 40, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  name: { marginHorizontal: -2, textAlign: 'center' },
});
