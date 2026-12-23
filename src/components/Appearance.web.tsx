import { useState } from 'react';
import { View } from 'react-native';
import { Text } from './Text';
import { Choice, styles } from './ui';

const THEMES = { auto: ['Automatic', 'Like your device'], bright: ['Bright'], dark: ['Dark'] };

const apply = (theme: string) => {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('theme', theme);
};

/** index.html applies the choice when the page opens. */
export function Appearance() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? 'auto');
  const choose = (next: string) => {
    apply(next);
    setTheme(next);
  };
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.heading}>Appearance</Text>
      {Object.entries(THEMES).map(([key, [label, detail]]) => (
        <Choice key={key} label={label} detail={detail} selected={theme === key} onPress={() => choose(key)} />
      ))}
    </View>
  );
}
