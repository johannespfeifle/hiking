import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** True while this screen is open and the app is in front with the phone unlocked. */
export function useVisible(): boolean {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const [focused, setFocused] = useState(true);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return active && focused;
}
