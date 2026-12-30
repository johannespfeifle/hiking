import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';

// Not while the app is open. The screen says the same.
Notifications.setNotificationHandler({
  handleNotification: async () => {
    const show = AppState.currentState !== 'active';
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
  },
});

export async function allowNotifications(): Promise<boolean> {
  return (await Notifications.requestPermissionsAsync()).granted;
}

export async function canNotify(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

/** Created on the phone itself, so it works without a connection. A new one takes the place of the last one with the same `id`. */
export async function notify(id: string, title: string, body: string) {
  await Notifications.scheduleNotificationAsync({ identifier: id, content: { title, body, sound: true }, trigger: null });
}

/** Takes a message away that is no longer true. */
export const dismiss = (id: string) => Notifications.dismissNotificationAsync(id);
