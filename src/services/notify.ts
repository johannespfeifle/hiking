import * as Notifications from 'expo-notifications';

// Also show them while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
  }),
});

export async function allowNotifications(): Promise<boolean> {
  return (await Notifications.requestPermissionsAsync()).granted;
}

export async function canNotify(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

/** Created on the phone itself, so it works without a connection. */
export async function notify(title: string, body: string) {
  await Notifications.scheduleNotificationAsync({ content: { title, body, sound: true }, trigger: null });
}
