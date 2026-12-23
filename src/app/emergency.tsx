import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Linking, Share, View } from 'react-native';
import { Page } from '../components/Page';
import { Text } from '../components/Text';
import { attempt, Button, styles } from '../components/ui';
import { store } from '../data';
import { formatTime } from '../lib/format';
import { inSwitzerland } from '../lib/transit';
import { toSeaLevel } from '../services/seaLevel';

interface Spot { lat: number; lng: number; ele: number | null; t: number }

function lastSpot(): Spot | null {
  const hike = store.activeHike();
  return (hike && store.hikePoints(hike.id).at(-1)) ?? null;
}

/** Works without internet. Only the call and the message need a phone network. */
export default function Emergency() {
  const [spot, setSpot] = useState(lastSpot);
  useEffect(() => {
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
      .then(async ({ coords, timestamp }) => {
        const [ele] = await toSeaLevel([coords.altitude]);
        setSpot({ lat: coords.latitude, lng: coords.longitude, ele, t: timestamp });
      })
      .catch((e) => console.warn('No position:', e));
  }, []);

  const call = (number: string) => attempt('Could not call', () => Linking.openURL(`tel:${number}`));
  const share = () =>
    attempt('Could not share', () => {
      if (!spot) throw new Error('Your position is not known yet.');
      const position = `${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}`;
      return Share.share({
        message: `I need help. My position at ${formatTime(spot.t)}: ${position}\nhttps://maps.apple.com/?ll=${position.replace(' ', '')}&q=Position`,
      });
    });

  return (
    <Page>
      <Text style={styles.label}>Your position</Text>
      {spot ? (
        <>
          <Text style={{ ...styles.value, fontSize: 30 }} selectable>{spot.lat.toFixed(5)}</Text>
          <Text style={{ ...styles.value, fontSize: 30 }} selectable>{spot.lng.toFixed(5)}</Text>
          <Text style={styles.text}>
            {spot.ele === null ? '' : `${Math.round(spot.ele)} m above sea level, `}measured at {formatTime(spot.t)}
          </Text>
        </>
      ) : (
        <Text style={styles.text}>Waiting for GPS…</Text>
      )}
      <Button title="Call 112" icon="call-outline" kind="primary" onPress={() => call('112')} />
      {spot && inSwitzerland(spot) && (
        <Button title="Call Rega, 1414 (in Switzerland)" icon="call-outline" onPress={() => call('1414')} />
      )}
      <Button title="Send my position" icon="share-outline" onPress={share} />
      <View style={{ gap: 6 }}>
        <Text style={styles.text}>112 works all over Europe, also through other networks if yours has no signal.</Text>
        <Text style={styles.text}>Say where you are, what happened, how many people are hurt, and how the weather is.</Text>
        <Text style={styles.text}>Alpine distress signal: six signs in one minute by light or whistle, then a minute of rest, and again.</Text>
      </View>
    </Page>
  );
}
