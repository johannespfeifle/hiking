import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** True while the app is in front with the phone unlocked, or the browser tab is. */
export function useVisible(): boolean {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  return active;
}
