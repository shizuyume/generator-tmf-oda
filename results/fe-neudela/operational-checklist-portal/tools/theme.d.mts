/** `theme` of spec/layout.yaml; layoutRegistry.mjs says what each can be. */
export interface Theme {
  preset?: string;
  primary?: string;
  neutral?: string;
  radius?: string;
  density?: string;
  font?: string | { name: string; stylesheet: string };
  components?: Record<string, Record<string, string | boolean>>;
  tokens?: { light?: Record<string, string>; dark?: Record<string, string> };
}

/** One of `themes` of spec/layout.yaml: a theme with the name the user picks it by. */
export interface NamedTheme extends Theme {
  name: string;
}

export function themeCss(theme?: Theme): string;
export function recoloured(css: string, theme?: Theme): string;
export function paintedFor(themes: Theme[]): Theme;
export function fontSheet(theme?: Theme): string | null;
export function themedPage(html: string, theme?: Theme, icon?: string): string;
export function contrastProblems(sheets: string[]): string[];
