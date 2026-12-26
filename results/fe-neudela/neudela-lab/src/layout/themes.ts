import THEMES from '../../spec/layout.yaml?themes';
import { savedTheme, saveTheme } from './chosen';

// With a single `theme` in spec/layout.yaml, or none, this list is empty and the look is a stylesheet
// like any other (spec/layout.yaml?theme.css).

export const THEME_NAMES = THEMES.map((t) => t.name);

/** The one chosen last, as long as the layout still has it; else the first. */
export function readInitialTheme(): string | undefined {
  const saved = savedTheme();
  return saved && THEME_NAMES.includes(saved) ? saved : THEME_NAMES[0];
}

/** Puts a theme on in place of the one before, and remembers it. */
export function wearTheme(name?: string) {
  const theme = THEMES.find((t) => t.name === name);
  if (!theme) return;
  // a font stays once it is there: going back to it does not fetch it again
  if (theme.font && ![...document.querySelectorAll('link')].some((l) => l.getAttribute('href') === theme.font)) {
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: theme.font }));
  }
  let sheet = document.getElementById('lab-theme');
  if (!sheet) {
    sheet = Object.assign(document.createElement('style'), { id: 'lab-theme' });
    document.head.append(sheet);
  }
  sheet.textContent = theme.css;
  saveTheme(theme.name);
}
