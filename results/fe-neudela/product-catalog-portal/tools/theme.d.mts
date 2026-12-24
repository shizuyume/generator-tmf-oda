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

export function themeCss(theme?: Theme): string;
export function recoloured(css: string, theme?: Theme): string;
export function themedPage(html: string, theme?: Theme, icon?: string): string;
export function contrastProblems(sheets: string[]): string[];
