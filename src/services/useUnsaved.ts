import { usePreventRemove } from 'expo-router';
import { useState } from 'react';
import { Platform } from 'react-native';
import { Alert } from '../components/alert';

/**
 * In the web version, one wrong click on the bar would close a page and drop what was typed there,
 * so this asks first. Call the returned function before leaving on purpose, such as after saving.
 */
export function useUnsaved(changed: boolean): () => void {
  const [leaving, setLeaving] = useState(false);
  const release = usePreventRemove(Platform.OS === 'web' && changed && !leaving, ({ repeat }) =>
    Alert.alert('Close without saving?', 'What you changed on this page would be lost.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Close',
        style: 'destructive',
        onPress: () => {
          setLeaving(true);
          repeat();
        },
      },
    ]),
  );
  return () => {
    setLeaving(true);
    release();
  };
}
