import { ScrollView, View } from 'react-native';
import { store, useStore } from '../data';
import { BASEMAPS, OVERLAYS, overlaySetting, toBasemap, type Basemap, type Overlay } from '../services/mapStyles';
import { Text } from './Text';
import { Button, Choice, styles, Toggle } from './ui';

export function MapChoices() {
  const basemap = toBasemap(useStore((s) => s.getSetting('basemap')));
  const on = useStore((s) => (Object.keys(OVERLAYS) as Overlay[]).filter((key) => s.getSetting(overlaySetting(key)) === 'on'));
  return (
    <View style={{ gap: 8 }}>
      {(Object.keys(BASEMAPS) as Basemap[]).map((key) => (
        <Choice
          key={key}
          label={BASEMAPS[key].name}
          detail={BASEMAPS[key].about}
          selected={key === basemap}
          onPress={() => store.setSetting('basemap', key)}
        />
      ))}
      <Text style={[styles.label, { marginTop: 8 }]}>On top of the map</Text>
      {(Object.keys(OVERLAYS) as Overlay[]).map((key) => (
        <Toggle
          key={key}
          label={OVERLAYS[key].name}
          detail={OVERLAYS[key].about}
          value={on.includes(key)}
          onChange={(v) => store.setSetting(overlaySetting(key), v ? 'on' : 'off')}
        />
      ))}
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
