import { useLayoutEffect, useState } from 'react';

import { type Theme, loadTheme, saveTheme } from '../services/preferences';
import { useMedia } from './useMedia';

/** Matches the surfaces in styles.css. It colours the phone's status bar. */
const STATUS_BAR = { light: '#ffffff', dark: '#131418' };

export function useTheme() {
  const [theme, setTheme] = useState(loadTheme);
  const phoneIsDark = useMedia('(prefers-color-scheme: dark)');
  const isDark = theme === 'auto' ? phoneIsDark : theme === 'dark';

  // Before the first paint, so that the wrong colours never flash.
  useLayoutEffect(() => {
    const shown = isDark ? 'dark' : 'light';
    document.documentElement.dataset.theme = shown;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', STATUS_BAR[shown]);
  }, [isDark]);

  const choose = (next: Theme) => {
    saveTheme(next);
    setTheme(next);
  };
  return { theme, isDark, choose };
}
