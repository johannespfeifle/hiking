import { Tabs } from 'expo-router/js-tabs';
import { Platform } from 'react-native';
import { CloseButton } from '../../components/Menu';
import { font } from '../../components/Text';
import { colors, styles } from '../../components/ui';

/** The pages of the menu. The menu itself lies over the map, see MapScreen. */
export default function TabLayout() {
  return (
    <Tabs
      tabBar={() => null}
      screenOptions={{
        headerStyle: { backgroundColor: colors.background, ...(Platform.OS === 'web' && { height: 48 }) },
        headerTitleStyle: { ...styles.heading, fontFamily: font },
        headerShadowVisible: false,
        headerRight: () => <CloseButton />,
        sceneStyle: { backgroundColor: colors.background },
        animation: 'none',
        freezeOnBlur: true,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Map', headerShown: false }} />
      <Tabs.Screen name="hikes" options={{ title: 'Hikes' }} />
      <Tabs.Screen name="places" options={{ title: 'Places' }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
    </Tabs>
  );
}
