import { View } from 'react-native';
import { store, useStore } from '../data';
import { LANGUAGES, type Language } from '../lib/wikipedia';
import { BASEMAPS, OVERLAYS, overlaySetting, toBasemap, type Basemap, type Overlay } from '../services/mapStyles';
import { LINES, useLineSetting, type LineSetting } from '../services/useSavedLines';
import { showStops, useStopsSetting } from '../services/useStops';
import { setWikipediaLanguage, showWikipedia, useWikipediaSetting } from '../services/useArticles';
import { Text } from './Text';
import { Chip, Section, styles } from './ui';

const STOPS = { name: 'Public transport', about: 'Tap a stop for its departures and lines. Zoom out for the railway network.' };
const ARTICLES = { name: 'Wikipedia', about: 'History and sights. Tap a dot to read about it.' };

/** The map and what lies on top of it. `explain` adds a line about each that is chosen. */
export function MapChips({ explain }: { explain?: boolean }) {
  const basemap = toBasemap(useStore((s) => s.getSetting('basemap')));
  const on = useStore((s) => (Object.keys(OVERLAYS) as Overlay[]).filter((key) => s.getSetting(overlaySetting(key)) === 'on'));
  const lines = { plannedOnMap: useLineSetting('plannedOnMap'), walkedOnMap: useLineSetting('walkedOnMap') };
  const stops = useStopsSetting();
  const wikipedia = useWikipediaSetting();
  const layers: { name: string; about: string; on: boolean; set: (on: boolean) => void }[] = [
    ...(Object.keys(LINES) as LineSetting[]).map((key) => ({
      ...LINES[key],
      on: lines[key],
      set: (v: boolean) => store.setSetting(key, v ? 'on' : 'off'),
    })),
    ...(Object.keys(OVERLAYS) as Overlay[]).map((key) => ({
      ...OVERLAYS[key],
      on: on.includes(key),
      set: (v: boolean) => store.setSetting(overlaySetting(key), v ? 'on' : 'off'),
    })),
    { ...STOPS, on: stops, set: showStops },
    { ...ARTICLES, on: wikipedia.on, set: showWikipedia },
  ];
  return (
    <>
      <Section title="Map">
        <View style={styles.buttons}>
          {(Object.keys(BASEMAPS) as Basemap[]).map((key) => (
            <Chip key={key} role="radio" title={BASEMAPS[key].name} on={key === basemap} onPress={() => store.setSetting('basemap', key)} />
          ))}
        </View>
        {explain && <Text style={styles.small}>{BASEMAPS[basemap].about}</Text>}
      </Section>
      <Section title="Layers">
        <View style={styles.buttons}>
          {layers.map((l) => <Chip key={l.name} role="switch" title={l.name} on={l.on} onPress={() => l.set(!l.on)} />)}
        </View>
        {explain && layers.map((l) => l.on && <Text key={l.name} style={styles.small}>{l.name}: {l.about}</Text>)}
      </Section>
      {wikipedia.on && (
        <Section title="Language of Wikipedia">
          <View style={styles.buttons}>
            {(Object.keys(LANGUAGES) as Language[]).map((key) => (
              <Chip key={key} role="radio" title={LANGUAGES[key]} on={key === wikipedia.language} onPress={() => setWikipediaLanguage(key)} />
            ))}
          </View>
          {explain && <Text style={styles.small}>The language of the area usually has the most places.</Text>}
        </Section>
      )}
    </>
  );
}
