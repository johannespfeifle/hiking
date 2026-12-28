import { usePreventRemove } from 'expo-router';
import { useState } from 'react';
import { Alert } from '../components/alert';

const askToDrop = (what: string, onDrop: () => void) =>
  Alert.alert(`${what} without saving?`, 'What you changed on this page would be lost.', [
    { text: 'Keep editing', style: 'cancel' },
    { text: what, style: 'destructive', onPress: onDrop },
  ]);

/** Goes back from editing a page to reading it. Asks first if something was typed. */
export const stopEditing = (changed: boolean, stop: () => void) => (changed ? askToDrop('Go back', stop) : stop());

/**
 * One wrong tap on the menu would close a page and drop what was typed there,
 * so this asks first. Call the returned function before leaving on purpose, such as after saving.
 */
export function useUnsaved(changed: boolean): () => void {
  const [leaving, setLeaving] = useState(false);
  const release = usePreventRemove(changed && !leaving, ({ repeat }) =>
    askToDrop('Close', () => {
      setLeaving(true);
      repeat();
    }),
  );
  return () => {
    setLeaving(true);
    release();
  };
}
