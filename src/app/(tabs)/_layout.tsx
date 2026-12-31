import { Tabs } from 'expo-router/js-tabs';
import { ImportButton } from '../../components/ImportButton';
import { PageHeader } from '../../components/Menu';
import { colors } from '../../components/ui';

/** The pages of the menu. The menu itself lies over the map, see MapScreen. */
export default function TabLayout() {
  return (
    <Tabs
      tabBar={() => null}
      screenOptions={{
        header: (props) => <PageHeader {...props} />,
        sceneStyle: { backgroundColor: colors.background },
        animation: 'none',
        freezeOnBlur: true,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Map', headerShown: false }} />
      <Tabs.Screen name="hikes" options={{ title: 'Hikes', headerRight: () => <ImportButton /> }} />
      <Tabs.Screen name="places" options={{ title: 'Places' }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
    </Tabs>
  );
}
