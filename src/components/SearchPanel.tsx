import { Linking, ScrollView, View } from 'react-native';
import type { Hit } from '../lib/search';
import { SOURCES_URL } from '../lib/stops';
import { Text } from './Text';
import { attempt, Button, Row, styles } from './ui';

/** What the search found, above the field in the menu. */
export function SearchPanel({ hits, busy, full, problem, onPick, onMore }: {
  hits: Hit[]; busy: boolean; full: boolean; problem: string; onPick: (hit: Hit) => void; onMore: () => void;
}) {
  return (
    <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      {hits.map((h, i) => (
        <Row key={`${h.own?.id ?? ''}${h.name}${h.lat},${h.lng}`} title={h.name} detail={h.detail} last={i === hits.length - 1} onPress={() => onPick(h)} />
      ))}
      <View style={[styles.window, hits.length > 0 && { paddingTop: 2 }]}>
        {hits.length === 0 && (
          <Text accessibilityLiveRegion="polite" style={styles.text}>{busy ? 'Searching…' : problem || 'Nothing found.'}</Text>
        )}
        {!full && !busy && (
          <View style={styles.buttons}>
            <Button title="Search further" onPress={onMore} />
          </View>
        )}
        <Text
          accessibilityRole="link"
          style={styles.small}
          onPress={() => attempt('Could not open the page', () => Linking.openURL(SOURCES_URL))}
        >
          Places from OpenStreetMap and <Text style={[styles.small, { textDecorationLine: 'underline' }]}>Transitous</Text>
        </Text>
      </View>
    </ScrollView>
  );
}
