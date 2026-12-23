import { ScrollView, View } from 'react-native';
import { store, useStore } from '../data';
import { LANGUAGES, type Language } from '../lib/wikipedia';
import { BASEMAPS, OVERLAYS, overlaySetting, toBasemap, type Basemap, type Overlay } from '../services/mapStyles';
import { showStops, useStopsSetting } from '../services/useStops';
import { setWikipediaLanguage, showWikipedia, useWikipediaSetting } from '../services/useArticles';
import { Text } from './Text';
import { Button, Chip, Choice, styles, Toggle } from './ui';

const useChoices = () => ({
  basemap: toBasemap(useStore((s) => s.getSetting('basemap'))),
  on: useStore((s) => (Object.keys(OVERLAYS) as Overlay[]).filter((key) => s.getSetting(overlaySetting(key)) === 'on')),
});
const chooseMap = (key: Basemap) => store.setSetting('basemap', key);
const turn = (key: Overlay, on: boolean) => store.setSetting(overlaySetting(key), on ? 'on' : 'off');

function Languages() {
  const { language } = useWikipediaSetting();
  return (
    <View style={styles.buttons}>
      {(Object.keys(LANGUAGES) as Language[]).map((key) => (
        <Chip key={key} role="radio" title={LANGUAGES[key]} on={key === language} onPress={() => setWikipediaLanguage(key)} />
      ))}
    </View>
  );
}

export function MapChoices() {
  const { basemap, on } = useChoices();
  const stops = useStopsSetting();
  const wikipedia = useWikipediaSetting();
  return (
    <View style={{ gap: 8 }}>
      {(Object.keys(BASEMAPS) as Basemap[]).map((key) => (
        <Choice
          key={key}
          label={BASEMAPS[key].name}
          detail={BASEMAPS[key].about}
          selected={key === basemap}
          onPress={() => chooseMap(key)}
        />
      ))}
      <Text style={[styles.label, { marginTop: 8 }]}>On top of the map</Text>
      {(Object.keys(OVERLAYS) as Overlay[]).map((key) => (
        <Toggle
          key={key}
          label={OVERLAYS[key].name}
          detail={OVERLAYS[key].about}
          value={on.includes(key)}
          onChange={(v) => turn(key, v)}
        />
      ))}
      <Toggle
        label="Public transport"
        detail="Tap a stop for its departures and lines. Zoom out for the railway network (© OpenStreetMap, Overture Maps)."
        value={stops}
        onChange={showStops}
      />
      <Toggle
        label="Wikipedia"
        detail="History and sights. Tap a dot to read about it."
        value={wikipedia.on}
        onChange={showWikipedia}
      />
      {wikipedia.on && (
        <>
          <Languages />
          <Text style={styles.small}>The language of the area usually has the most places.</Text>
        </>
      )}
    </View>
  );
}

/** The same choices without explanations, so that the map stays in view while planning. */
export function MapChips() {
  const { basemap, on } = useChoices();
  const stops = useStopsSetting();
  const wikipedia = useWikipediaSetting();
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.buttons}>
        {(Object.keys(OVERLAYS) as Overlay[]).map((key) => (
          <Chip key={key} role="switch" title={OVERLAYS[key].name} on={on.includes(key)} onPress={() => turn(key, !on.includes(key))} />
        ))}
        <Chip role="switch" title="Public transport" on={stops} onPress={() => showStops(!stops)} />
        <Chip role="switch" title="Wikipedia" on={wikipedia.on} onPress={() => showWikipedia(!wikipedia.on)} />
      </View>
      {wikipedia.on && <Languages />}
      <Text style={styles.label}>Map</Text>
      <View style={styles.buttons}>
        {(Object.keys(BASEMAPS) as Basemap[]).map((key) => (
          <Chip key={key} role="radio" title={BASEMAPS[key].name} on={key === basemap} onPress={() => chooseMap(key)} />
        ))}
      </View>
    </View>
  );
}

export function LayersPanel({ onClose }: { onClose: () => void }) {
  return (
    <View style={{ gap: 12 }}>
      <ScrollView style={{ maxHeight: 360 }}>
        <MapChoices />
      </ScrollView>
      <Button title="Done" onPress={onClose} />
    </View>
  );
}
