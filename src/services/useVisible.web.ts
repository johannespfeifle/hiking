import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** True while the browser tab is in front. The map lies behind every page, so it is never left. */
export function useVisible(): boolean {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  return active;
}
