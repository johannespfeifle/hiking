import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { font } from '../components/Text';
import { WebMap } from '../components/MapScreen';
import { CloseButton } from '../components/WebMenu';
import { colors, styles } from '../components/ui';
import { recoverHike } from '../services/recording';

const WEB = Platform.OS === 'web';

export const unstable_settings = { initialRouteName: '(tabs)' };

export default function RootLayout() {
  useEffect(() => {
    recoverHike().catch((e) => console.warn('Could not check the running hike:', e));
  }, []);

  const pages = (
    <Stack
      screenOptions={{
        headerTintColor: colors.text,
        headerTitleStyle: { ...styles.heading, fontFamily: font },
        headerBackTitleStyle: { fontFamily: font, fontSize: 16 },
        headerStyle: { backgroundColor: colors.background, ...(WEB && { height: 48 }) },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
        animation: 'none',
        ...(WEB && { headerRight: () => <CloseButton /> }),
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Back' }} />
      <Stack.Screen name="place/[id]" options={{ title: 'Place' }} />
      <Stack.Screen name="list/[id]" options={{ title: 'List' }} />
      <Stack.Screen name="route/[id]" options={{ title: 'Route' }} />
      <Stack.Screen name="hike/[id]" options={{ title: 'Hike' }} />
      <Stack.Screen name="transport" options={{ title: 'Trains and buses' }} />
      <Stack.Screen name="import" options={{ title: 'Import from Google Maps' }} />
      <Stack.Screen name="sync" options={{ title: 'Sync' }} />
      <Stack.Screen name="emergency" options={{ title: 'Emergency' }} />
    </Stack>
  );
  return (
    <>
      <StatusBar style="light" />
      {WEB ? <WebMap pages={pages} /> : pages}
    </>
  );
}
