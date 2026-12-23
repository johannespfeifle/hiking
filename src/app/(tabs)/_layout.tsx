import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useRef } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font } from '../../components/Text';
import { CloseButton } from '../../components/WebMenu';
import { attempt, colors, styles, type IconName } from '../../components/ui';
import { store, useStore } from '../../data';
import { getMap, setMap } from '../../services/mapState';
import { canRecord, startHike } from '../../services/recording';

const icon = (name: IconName) =>
  function TabIcon({ color, size }: { color: unknown; size: number }) {
    return <Ionicons name={name} size={size} color={color as string} />;
  };

/** The web version has a menu at the left edge instead. */
const WEB = Platform.OS === 'web';

export default function TabLayout() {
  const status = useStore((s) => s.activeHike()?.status);
  const starting = useRef(false);
  const insets = useSafeAreaInsets();

  /** Starts a hike, or goes back to the one that is running. */
  const record = async () => {
    if (starting.current) return;
    starting.current = true;
    await attempt('Could not start recording', async () => {
      if (!store.activeHike()) {
        await startHike();
        setMap({ mapWhileRecording: false });
      }
      const { plan } = getMap();
      setMap({ selectedPlace: null, candidate: null, plan: plan?.waypoints.length ? plan : null });
      router.navigate('/');
    });
    starting.current = false;
  };

  return (
    <Tabs
      {...(WEB && { tabBar: () => null })}
      screenOptions={{
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.background, borderTopColor: colors.line, height: 56 + insets.bottom },
        tabBarLabelStyle: { fontFamily: font, fontSize: 11, lineHeight: 14 },
        headerStyle: { backgroundColor: colors.background, ...(WEB && { height: 48 }) },
        headerTitleStyle: { ...styles.heading, fontFamily: font },
        headerShadowVisible: false,
        ...(WEB && { headerRight: () => <CloseButton /> }),
        sceneStyle: { backgroundColor: colors.background },
        animation: 'none',
        freezeOnBlur: true,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Map', headerShown: false, tabBarIcon: icon('map-outline') }} />
      <Tabs.Screen name="hikes" options={{ title: 'Hikes', tabBarIcon: icon('footsteps-outline') }} />
      <Tabs.Screen
        name="record"
        options={{
          ...(canRecord ? {} : { href: null }),
          title: status === 'recording' ? 'Recording' : status === 'paused' ? 'Paused' : 'Record',
          tabBarInactiveTintColor: colors.text,
          tabBarIcon: ({ size }) => (
            <Ionicons name={status === 'paused' ? 'pause-circle' : status ? 'radio-button-on' : 'radio-button-off'} size={size + 8} color={colors.text} />
          ),
        }}
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            void record();
          },
        }}
      />
      <Tabs.Screen name="places" options={{ title: 'Places', tabBarIcon: icon('bookmark-outline') }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: icon('settings-outline') }} />
    </Tabs>
  );
}
