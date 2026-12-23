import type { AlertButton } from 'react-native';

/** React Native's own Alert does nothing in a browser. */
export const Alert = {
  alert(title: string, message?: string, buttons: AlertButton[] = []) {
    const text = [title, message].filter(Boolean).join('\n\n');
    const action = buttons.find((b) => b.style !== 'cancel');
    if (!buttons.some((b) => b.style === 'cancel')) {
      window.alert(text);
      action?.onPress?.();
    } else if (window.confirm(text)) action?.onPress?.();
    else buttons.find((b) => b.style === 'cancel')?.onPress?.();
  },
};
