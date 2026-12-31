import { View } from 'react-native';
import { ALL_SPORTS, SPORTS } from '../lib/sports';
import type { Sport } from '../lib/types';
import { WindowTitle } from './Menu';
import { Row, styles } from './ui';

/** Opens from the circle in the menu. Before a recording, a sport starts it. During one, it changes what that is. */
export function SportsPanel({ recording, now, onPick, onClose }: { recording: boolean; now: Sport; onPick: (sport: Sport) => void; onClose: () => void }) {
  return (
    <View style={{ paddingBottom: 6 }}>
      <View style={[styles.window, { paddingBottom: 4 }]}>
        <WindowTitle title={recording ? 'Sport' : 'Record'} onClose={onClose} />
      </View>
      {ALL_SPORTS.map((s) => <Row key={s} title={SPORTS[s].name} on={recording && s === now} last={s === ALL_SPORTS.at(-1)} onPress={() => onPick(s)} />)}
    </View>
  );
}
