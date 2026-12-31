import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { photoOf } from '../lib/satelliteMap';
import { Text } from './Text';
import { colors, styles } from './ui';

const SIDE = 42;
/** When photos did not load. Rows come and go while scrolling, and without a connection each of them would ask again. */
const failures = new Map<string, number>();
const PAUSE = 60_000;
const failedLately = (uri: string) => Date.now() - (failures.get(uri) ?? 0) < PAUSE;

/** A place from above. Without a connection, the symbol of its list stays in its place. */
export function PlacePhoto({ place, emoji }: { place: { lat: number; lng: number }; emoji: string }) {
  const { uri, size, left, top } = photoOf(place, SIDE);
  const [failed, setFailed] = useState(() => (failedLately(uri) ? uri : null));
  const onError = () => {
    failures.set(uri, Date.now());
    setFailed(uri);
  };
  return (
    <View aria-hidden style={local.frame}>
      <Text style={styles.text}>{emoji}</Text>
      {failed !== uri && (
        // Photos from above hardly change, so what was loaded once is never asked for again.
        <Image source={{ uri, cache: 'force-cache' }} onError={onError} style={{ position: 'absolute', width: size, height: size, left, top }} />
      )}
    </View>
  );
}

const local = StyleSheet.create({
  frame: { width: SIDE, height: SIDE, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
});
