import first from '../../spec/layout.yaml';
import { app, layouts } from '../../spec/layout.yaml?layouts';

// `themes` of spec/layout.yaml: several looks of which the user picks one (themes.ts puts on its
// stylesheet). A theme can also arrange the app its own way; the pages are built from the layout that is
// chosen when the app starts, so another one means loading the app again.

const STORAGE_KEY = `${app}:look`;

/** The theme chosen last, if there ever was one. */
export function savedTheme(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // storage unavailable (private mode)
  }
}

export function saveTheme(name: string) {
  try {
    localStorage.setItem(STORAGE_KEY, name);
  } catch {
    // not remembered; a theme that only has other colours still works for this session
  }
}

const saved = savedTheme();

export const LAYOUT = (layouts.find((l) => l.name === saved) ?? layouts[0])?.layout ?? first;

/** Another theme is another arrangement too. */
export const ARRANGED_BY_THEME = layouts.length > 0;
