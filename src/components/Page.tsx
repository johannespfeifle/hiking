import { ScrollView, type ScrollViewProps } from 'react-native';
import { useFit } from '../services/useFit';
import { styles } from './ui';

/** A page that scrolls. */
export function Page(props: ScrollViewProps) {
  const fit = useFit();
  return <ScrollView ref={fit} style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" {...props} />;
}
