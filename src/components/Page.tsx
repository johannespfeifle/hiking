import { useState, type ReactNode } from 'react';
import { ScrollView, View, type ScrollViewProps } from 'react-native';
import { useFit } from '../services/useFit';
import { styles } from './ui';

/** A page that scrolls. `footer` is for the main step: buttons that always stay in view below it. */
export function Page({ footer, ...props }: ScrollViewProps & { footer?: ReactNode }) {
  const [below, setBelow] = useState(0);
  const fit = useFit(footer ? below : 0);
  // The same with and without a footer. Otherwise a page that is edited gets a new scroll view, which useFit does not know.
  return (
    <View style={styles.screen}>
      <ScrollView {...fit} style={{ flex: 1 }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" {...props} />
      {footer && <View style={styles.footer} onLayout={(e) => setBelow(e.nativeEvent.layout.height)}>{footer}</View>}
    </View>
  );
}
