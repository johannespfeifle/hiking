import { useState } from 'react';
import { View } from 'react-native';
import { Chip, Section, styles } from './ui';

const THEMES = { auto: 'Like your device', bright: 'Bright', dark: 'Dark' };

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
    <Section title="Appearance">
      <View style={styles.buttons}>
        {Object.entries(THEMES).map(([key, title]) => (
          <Chip key={key} role="radio" title={title} on={theme === key} onPress={() => choose(key)} />
        ))}
      </View>
    </Section>
  );
}
