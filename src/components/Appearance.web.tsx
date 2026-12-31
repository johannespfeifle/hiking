import { useState } from 'react';
import { Choice, Section } from './ui';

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
      <Choice titles={THEMES} value={theme in THEMES ? (theme as keyof typeof THEMES) : 'auto'} onChange={choose} />
    </Section>
  );
}
