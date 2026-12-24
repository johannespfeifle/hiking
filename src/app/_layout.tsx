import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { MapScreen } from '../components/MapScreen';
import { PageHeader } from '../components/Menu';
import { colors } from '../components/ui';
import { recoverHike } from '../services/recording';
import { useBarStyle } from '../services/useBarStyle';

export const unstable_settings = { initialRouteName: '(tabs)' };

export default function RootLayout() {
  const statusBarStyle = useBarStyle();
  useEffect(() => {
    recoverHike().catch((e) => console.warn('Could not check the running hike:', e));
  }, []);

  const pages = (
    <Stack
      screenOptions={{
        header: (props) => <PageHeader {...props} />,
        contentStyle: { backgroundColor: colors.background },
        animation: 'none',
        statusBarStyle, // Otherwise an open page makes it white, also above a bright map.
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="place/[id]" options={{ title: 'Place' }} />
      <Stack.Screen name="list/[id]" options={{ title: 'List' }} />
      <Stack.Screen name="route/[id]" options={{ title: 'Route' }} />
      <Stack.Screen name="hike/[id]" options={{ title: 'Hike' }} />
      <Stack.Screen name="transport" options={{ title: 'Trains and buses' }} />
      <Stack.Screen name="import" options={{ title: 'Import from Google Maps' }} />
      <Stack.Screen name="sync" options={{ title: 'Sync' }} />
    </Stack>
  );
  return <MapScreen pages={pages} />;
}
