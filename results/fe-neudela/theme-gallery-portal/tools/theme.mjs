// `theme` of spec/layout.yaml as CSS: neudela's colours made from one main colour, corners, density,
// font, and how a few components look. What the YAML does not name stays as neudela has it; without
// a theme there is no CSS at all.
//
//   themeCss(theme)               the stylesheet of the app, on top of neudela's and the template's
//   recoloured(css, theme)        neudela's stylesheet, where it writes a colour out instead of a token
//   themedPage(html, theme, icon) index.html with the font and the icon of the tab
//   fontSheet(theme)              the address of its font, null when there is nothing to fetch
//   paintedFor(themes)            the theme `recoloured` needs when the user can choose between several
//   contrastProblems(sheets)      what would be hard to read, for the tokens of these stylesheets
//
// Two rules hold for every main colour: buttons have exactly that colour, and all text that is made
// from it can be read (WCAG AA, 4.5 : 1) in light and dark.
import { contrast, fromLch, over, shift, toLch } from './colour.mjs';

/** neudela's own colours, from which others are made. The checks of the generator tell when neudela changes them. */
export const NEUDELA = {
  brand: { 25: '#fffcf7', 50: '#fdf7ed', 100: '#f8ebcd', 200: '#f1ce96', 300: '#eab05f', 400: '#e5963a', 500: '#df7e30', 600: '#c3571c', 700: '#a23c1b', 800: '#84301c', 900: '#6d291a', 950: '#3e130a' },
  slate: { 25: '#fcfcfd', 50: '#f9fafb', 100: '#f2f4f7', 200: '#e4e7ec', 300: '#d0d5dd', 400: '#98a2b3', 500: '#667085', 600: '#475467', 700: '#344054', 800: '#182230', 900: '#101828', 950: '#0c111d' },
  // [tint on light pages, text on it, text on dark pages]
  status: { success: ['#ecfdf5', '#059669', '#10b981'], warning: ['#fffbeb', '#d97706', '#f59e0b'], danger: ['#fef2f2', '#dc2626', '#ef4444'], info: ['#f0f9ff', '#0284c7', '#0ea5e9'] },
  gray: { 25: '#fafafa', 50: '#f5f5f6', 100: '#f0f1f1', 200: '#ececed', 300: '#cecfd2', 400: '#94969c', 500: '#85888e', 600: '#61646c', 700: '#333741', 800: '#1f242f', 900: '#161b26', 950: '#0c111d' },
};

/**
 * Whole looks to start from; what the YAML says next to `preset` comes on top. `night` = the greys of
 * dark pages, where they are others than on light ones.
 */
export const PRESETS = {
  neudela: {},
  ocean: { primary: '#0b6b9d', radius: 'lg', components: { sidebar: { tone: 'dark' } } },
  forest: {
    primary: '#2c7a4b',
    neutral: 'warm',
    night: 'brand', // a dark warm grey is brown
    components: { sidebar: { tone: 'tint' } },
    // the frame of a field can hardly be seen in neudela's dark
    tokens: { dark: { '--color-border': 'var(--slate-700)', '--color-border-hover': 'var(--slate-600)' } },
  },
  mono: { primary: '#1d1d20', neutral: 'gray', radius: 'sm', components: { card: { shadow: 'none' } } },
};

/** The greys: neudela's, which are a little blue, or as light and dark in another tone. */
export const NEUTRALS = {
  slate: (grey) => grey,
  gray: ({ l }) => ({ l, c: 0, h: 0 }),
  warm: ({ l, c }) => ({ l, c: c * 0.32, h: 65 }),
  brand: ({ l, c }, primary) => ({ l, c: isGrey(primary) ? 0 : c * 0.6, h: primary.h }),
};

/** Corners of buttons and fields in px. Those of cards are half as big again, of small things smaller. */
export const RADII = { none: 0, sm: 4, md: 8, lg: 12, xl: 16 };
export const SHADOWS = { none: 'none', sm: 'var(--shadow-sm)', md: 'var(--shadow-md)', lg: 'var(--shadow-lg)' };

/** Distances against the normal ones, and the height of a field in px. */
export const DENSITIES = { compact: { scale: 0.75, field: 32 }, normal: null, roomy: { scale: 1.25, field: 42 } };

/** Fonts with the four weights neudela uses: Inter comes with the app, the others from Google Fonts; `system` loads nothing. */
export const FONTS = ['Inter', 'IBM Plex Sans', 'Noto Sans', 'Nunito Sans', 'Open Sans', 'Plus Jakarta Sans', 'Poppins', 'Public Sans', 'Roboto', 'Source Sans 3', 'system'];

const WHITE = '#ffffff';
const AA = 4.5;
const isGrey = ({ c }) => c < 0.04;
const readableOn = (...backgrounds) => (hex) => backgrounds.every((b) => contrast(hex, b) >= AA);
/** 0.15 → "26": how a colour says how much of it is seen. */
const alpha = (hex, share) => `${hex}${Math.round(share * 255).toString(16).padStart(2, '0')}`;

/** The preset with the YAML on top; of the components and the tokens only what it names. */
export function wholeTheme({ preset = 'neudela', components = {}, tokens = {}, ...own } = {}) {
  const base = PRESETS[preset];
  const names = new Set([...Object.keys(base.components ?? {}), ...Object.keys(components)]);
  return {
    ...base,
    ...own,
    night: own.neutral ?? base.night,
    components: Object.fromEntries([...names].map((n) => [n, { ...base.components?.[n], ...components[n] }])),
    tokens: { light: { ...base.tokens?.light, ...tokens.light }, dark: { ...base.tokens?.dark, ...tokens.dark } },
  };
}

// ── colours ──

const greysOf = (scale, neutral, primary) => Object.fromEntries(Object.entries(scale).map(([step, hex]) => [step, neutral === 'slate' ? hex : fromLch(NEUTRALS[neutral](toLch(hex), toLch(primary)))]));

/** For light pages: tints to write on, then the main colour, dark enough to be text on them, and darker ones. */
function lightShades(primary, grey) {
  const tint = (l, share) => fromLch({ ...toLch(primary), l, c: Math.min(toLch(primary).c * share, 0.16) });
  const main = shift(primary, -1, readableOn(WHITE, grey[50]));
  // no darker than needed: a link that is almost black is not seen as one
  const darker = (least, times) => shift(main, -1, (hex) => contrast(hex, WHITE) >= Math.min(Math.max(least, contrast(main, WHITE) * times), 19));
  return {
    25: tint(0.992, 0.05), 50: tint(0.978, 0.1), 100: tint(0.945, 0.27), 200: tint(0.875, 0.55), 300: tint(0.8, 0.8), 400: tint(0.72, 0.95),
    500: main, 600: darker(5.2, 1.2), 700: darker(6.6, 1.4), 800: darker(8.7, 1.7), 900: darker(10.6, 2.1), 950: darker(16, 2.6),
  };
}

/** For dark pages: 200-400 are text and buttons, 500-600 carry white text, the others are lines and grounds. */
function darkShades(primary, grey) {
  const { c, h } = toLch(primary);
  // a grey is nothing special among dark greys: it turns around, to almost white
  const main = isGrey({ c }) ? fromLch({ l: 0.93, c, h }) : shift(primary, 1, (hex) => contrast(hex, grey[800]) >= 5);
  const lighter = (by) => fromLch({ l: Math.min(toLch(main).l + by, 0.97), c, h });
  const solid = readableOn(WHITE)(primary) ? shift(primary, 1, (hex) => contrast(hex, grey[900]) >= 3) : shift(primary, -1, readableOn(WHITE));
  const ground = (l) => fromLch({ l, c: Math.min(c, 0.09), h });
  return {
    200: lighter(0.13), 300: lighter(0.07), 400: main,
    500: solid, 600: fromLch({ ...toLch(solid), l: toLch(solid).l - 0.05 }), 700: fromLch({ ...toLch(solid), l: toLch(solid).l - 0.1 }),
    800: ground(0.4), 900: ground(0.32), 950: ground(0.24),
  };
}

/** A button: its colour, what is written on it, and how it looks under the pointer and pressed. */
function button(fill, dark) {
  const on = [WHITE, dark, '#000000'].find(readableOn(fill));
  const { l, c, h } = toLch(fill);
  // away from its text, unless there is no room left
  const by = (on === WHITE ? l < 0.35 : l < 0.9) ? 0.06 : -0.06;
  return { fill, on, hover: fromLch({ l: l + by, c, h }), active: fromLch({ l: l + 2 * by, c, h }) };
}

/** Second and third text: neudela's greys, moved until they can be read on every ground. */
function quietText(grey, direction, grounds) {
  const third = shift(grey[direction < 0 ? 400 : 500], direction, readableOn(...grounds));
  const { l, c, h } = toLch(third);
  return { second: fromLch({ l: l + direction * 0.07, c, h }), third };
}

/** Everything that is made from the main colour and the greys, for light and dark pages. */
export function paletteOf({ primary, neutral = 'slate', night = neutral }) {
  const main = primary ?? NEUDELA.brand[500];
  const [day, dusk] = [neutral, night].map((tone) => ({ grey: greysOf(NEUDELA.slate, tone, main), gray: greysOf(NEUDELA.gray, tone, main) }));
  const light = primary ? lightShades(primary, day.grey) : NEUDELA.brand;
  const dark = { ...light, ...(primary ? darkShades(primary, dusk.grey) : {}) };
  const [pale, deep] = [day.grey, dusk.grey];
  return {
    light: { ...day, shades: light, ...button(main, pale[950]), text: { first: pale[700], ...quietText(pale, -1, [WHITE, pale[50], light[50]]) } },
    dark: { ...dusk, shades: dark, ...button(dark[400], deep[950]), text: { first: deep[50], ...quietText(deep, 1, [deep[950], deep[900], deep[800], over(dark[400], 0.15, deep[900])]) } },
  };
}

const scaleTokens = (name, scale) => Object.fromEntries(Object.entries(scale).map(([step, hex]) => [`--${name}-${step}`, hex]));
const greyTokens = ({ grey, gray }) => ({ ...scaleTokens('slate', grey), ...scaleTokens('gray', gray) });
const buttonTokens = ({ fill, on, hover, active }) => ({ '--lab-fill': fill, '--lab-fill-hover': hover, '--lab-fill-active': active, '--color-text-on-primary': on });
const textTokens = ({ second, third }) => ({ '--color-text-secondary': second, '--color-text-tertiary': third });
/** Success, warning, danger and info keep their colour, but dark or light enough to be text on their own tint (an alert writes at 90%). */
const statusTokens = (dark, grey) => Object.fromEntries(Object.entries(NEUDELA.status).map(([name, [tint, onLight, onDark]]) => [`--color-${name}`, dark
  ? shift(onDark, 1, (hex) => [over(onDark, 0.15, grey[900]), grey[800]].every((g) => contrast(hex, g) >= 5.3))
  : shift(onLight, -1, (hex) => contrast(hex, tint) >= 5.3)]));

/** neudela's own tokens refer to these scales, so most of them follow by themselves. */
function colourTokens({ primary, neutral = 'slate', night = neutral }) {
  if (!primary && neutral === 'slate') return { light: {}, dark: {} };
  const { light, dark } = paletteOf({ primary, neutral, night });
  const { 200: s200, 300: s300, 400: s400, 500: s500, 600: s600, 700: s700, 800: s800, 900: s900, 950: s950 } = dark.shades;
  return {
    light: {
      ...(primary ? { ...scaleTokens('brand', light.shades), ...buttonTokens(light) } : {}),
      ...(neutral === 'slate' ? {} : { ...greyTokens(light), '--color-hero-bg': light.grey[100] }),
      ...textTokens(light.text),
      ...statusTokens(false),
    },
    dark: {
      ...(primary ? {
        ...scaleTokens('brand', { 200: s200, 300: s300, 400: s400, 500: s500, 600: s600, 700: s700, 800: s800, 900: s900, 950: s950 }),
        ...buttonTokens(dark),
        '--color-primary-light': alpha(s400, 0.15),
        '--color-nav-active-bg': alpha(s500, 0.15),
      } : {}),
      ...(night === neutral ? {} : greyTokens(dark)),
      ...(night === 'slate' ? {} : { '--color-hero-bg': dark.grey[900] }),
      ...textTokens(dark.text),
      ...statusTokens(true, dark.grey),
    },
  };
}

// A build loads the stylesheets in another order than the dev server, so a rule has to win by itself:
// `html .x` counts for more than `.x` of neudela, and for less than `.a .x` of the template.

// neudela and the template write on the main colour here; a button in a dialog is one like any other
const FILLED = {
  ':root .neuron-btn--primary:not(:disabled), :root .neuron-modal__footer .neuron-btn--primary:not(:disabled)': '--lab-fill',
  ':root .neuron-btn--primary:hover:not(:disabled), :root .neuron-modal__footer .neuron-btn--primary:hover:not(:disabled)': '--lab-fill-hover',
  ':root .neuron-btn--primary:active:not(:disabled), :root .neuron-modal__footer .neuron-btn--primary:active:not(:disabled)': '--lab-fill-active',
};

/** What neudela writes too faint in any colour. */
const REPAIRS = {
  'html .neuron-datepicker-day--muted': { opacity: 1 },
  'html .neuron-datepicker-text-input::placeholder': { color: 'var(--color-text-tertiary)' },
  // white text, so not the red that is text itself
  '.neuron-btn--danger, .neuron-btn--destructive, .neuron-modal--danger .neuron-modal__footer .neuron-btn--primary': { '--color-danger': 'var(--red-600)', '--color-danger-hover': 'var(--red-700)' },
};

// ── the top bar and the menu ──

/** Whatever is on a bar of its own colour, from that colour and the ink on it. */
function onBar(bar, ink, { fill, on }) {
  const inkIsLight = contrast(ink, '#000000') > contrast(ink, WHITE);
  // a ground away from the ink, so that text on it stands out more, not less
  const ground = (share) => over(inkIsLight ? '#000000' : WHITE, share, bar);
  const quiet = [shift(over(ink, 0.7, bar), inkIsLight ? 1 : -1, readableOn(bar, ground(0.12))), ink].find(readableOn(bar));
  return {
    '--color-bg-surface': bar, '--color-bg-sidebar': bar, '--color-bg-surface-hover': ground(0.12), '--color-border': over(ink, 0.18, bar),
    '--color-text-primary': ink, '--color-text-secondary': quiet, '--color-text-tertiary': quiet,
    '--color-nav-active-bg': ground(0.28), '--color-nav-active-text': ink,
    '--color-primary': ink, '--lab-fill': fill, '--color-text-on-primary': on,
    '--slate-200': over(ink, 0.35, bar), '--brand-500': ground(0.55), '--brand-600': ground(0.65), '--brand-400': ground(0.65),
  };
}

/** A tone → the tokens within the bar, in light and dark. */
export const TONES = {
  surface: null,
  tint: ({ light, dark }) => {
    const bar = (direction, { shades, text }, [ground, hover, active, line]) => ({
      '--color-bg-surface': ground, '--color-bg-sidebar': ground, '--color-bg-surface-hover': hover, '--color-border': line,
      '--color-nav-active-bg': active, '--color-nav-active-text': shades[direction < 0 ? 700 : 300],
      '--color-text-secondary': shift(text.second, direction, readableOn(ground, hover)), '--color-text-tertiary': shift(text.third, direction, readableOn(ground)),
    });
    return {
      light: bar(-1, light, [50, 100, 100, 200].map((step) => light.shades[step])),
      dark: bar(1, dark, [0.08, 0.16, 0.28, 0.2].map((share) => over(dark.shades[500], share, dark.grey[900]))),
    };
  },
  dark: ({ dark }) => {
    const { shades, text, grey } = dark;
    const bar = (ground) => ({
      ...onBar(ground, grey[50], dark),
      '--color-bg-surface-hover': grey[800], '--color-border': grey[800],
      '--color-text-secondary': text.second, '--color-text-tertiary': text.third,
      '--color-nav-active-bg': over(shades[500], 0.25, ground), '--color-nav-active-text': shades[300],
      '--color-primary': shades[400], '--slate-200': grey[700], '--brand-500': shades[500], '--brand-600': shades[600], '--brand-400': shades[400],
    });
    return { light: bar(grey[900]), dark: bar(grey[950]) };
  },
  brand: ({ light, dark: { shades: { 900: deep }, grey: { 50: ink } } }) => ({
    light: onBar(light.fill, light.on, { fill: light.on, on: light.fill }),
    dark: onBar(deep, ink, { fill: ink, on: deep }),
  }),
};
const BARS = { topbar: '.lab-topbar', sidebar: '.lab-sidebar' };

// ── the stylesheet ──

const rule = (selector, declarations) => {
  const lines = Object.entries(declarations).map(([property, value]) => `  ${property}: ${value};`);
  return lines.length ? [`${selector} {\n${lines.join('\n')}\n}`] : [];
};
const inside = (at, rules) => (rules.length ? [`${at} {\n${rules.join('\n').replace(/^/gm, '  ')}\n}`] : []);
// twice the same name, to count for more than neudela's own wherever this sheet is loaded
const LIGHT = ':root:root';
const DARK = '.dark-theme.dark-theme';
/** The parts of a donut or a divided bar, made from the main colour instead of the ones in src/pages/overview/charts.css. */
const CHART_BRAND = {
  light: ['brand-700', 'brand-300', 'slate-500', 'brand-500', 'brand-200', 'slate-700'],
  dark: ['brand-300', 'brand-600', 'slate-400', 'brand-800', 'brand-400', 'slate-600'],
};
const chartTokens = (steps) => Object.fromEntries(steps.map((step, i) => [`--chart-${i + 1}`, `var(--${step})`]));

const px = (n) => `${n}px`;
const radiusOf = (size) => (size === 'full' ? 'var(--radius-full)' : px(RADII[size]));

const corners = (base) => ({ '--radius-xs': px(base / 2), '--radius-sm': px(base * 0.75), '--radius-md': px(base), '--radius-lg': px(base * 1.5), '--radius-xl': px(base * 2) });

/** neudela's distances are steps of a quarter rem; the template has its own in px, times --lab-density. */
const distances = (scale) => ({ ...Object.fromEntries([1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24].map((n) => [`--space-${n}`, `${(n * scale) / 4}rem`])), '--lab-density': scale });

const controls = (field) => [
  ...rule(LIGHT, { '--lab-field': px(field) }),
  ...rule('html .neuron-btn--md', { height: px(field + 4) }),
  ...rule('html .neuron-btn--sm, html .neuron-input, html .neuron-dropdown__trigger, html .neuron-select__trigger, html .neuron-datepicker-trigger-btn', { height: px(field), 'min-height': px(field) }),
];

function componentRules({ button: buttons = {}, field = {}, card = {}, badge = {}, table = {} }) {
  const tokens = {
    ...(buttons.radius ? { '--lab-radius-button': radiusOf(buttons.radius) } : {}),
    ...(field.radius ? { '--lab-radius-field': radiusOf(field.radius) } : {}),
    ...(card.radius ? { '--lab-radius-card': radiusOf(card.radius) } : {}),
    ...(card.shadow ? { '--lab-card-shadow': SHADOWS[card.shadow] } : {}),
    ...(card.border === false ? { '--lab-card-line': 'transparent' } : {}),
    ...(badge.radius ? { '--lab-radius-badge': radiusOf(badge.radius) } : {}),
  };
  // neudela's components read these on themselves
  const own = (name) => ({ '--radius-sm': `var(${name})`, '--radius-md': `var(${name})`, '--radius-lg': `var(${name})` });
  return [
    ...rule(LIGHT, tokens),
    ...(buttons.radius ? rule('.neuron-btn, .neuron-btn-group', own('--lab-radius-button')) : []),
    ...(field.radius ? rule('.neuron-input, .neuron-input-wrapper, .neuron-dropdown__trigger, .neuron-select__trigger, .neuron-datepicker-trigger-btn', own('--lab-radius-field')) : []),
    // half a circle does not suit a box of several lines
    ...(field.radius ? rule('.neuron-textarea-wrapper.neuron-textarea-wrapper', { 'border-radius': 'min(var(--lab-radius-field), 16px)' }) : []),
    ...(badge.radius ? rule('.neuron-badge.neuron-badge', { 'border-radius': 'var(--lab-radius-badge)' }) : []),
    ...(table.striped ? rule('.lt-table .neuron-table__tr:nth-child(even) .neuron-table__td', { background: 'var(--color-bg-subtle)' }) : []),
    ...(table.lines === 'grid' ? rule('.lt-table .neuron-table__td:not(:last-child), .lt-table .neuron-table__th:not(:last-child)', { 'border-right': '1px solid var(--color-border)' }) : []),
    ...(table.lines === 'none' ? rule('.lt-table .neuron-table__tr .neuron-table__td', { 'border-bottom-color': 'transparent' }) : []),
  ];
}

/** Family and stylesheet of a font; null when it is the one index.html loads anyway. */
function fontOf(font = 'Inter') {
  if (font === 'Inter') return null;
  return typeof font === 'string' ? { name: font === 'system' ? null : font } : font;
}

export function themeCss(theme) {
  const { primary, neutral, night, radius, density, font, components, tokens } = wholeTheme(theme);
  const { light, dark } = colourTokens({ primary, neutral, night });
  const family = fontOf(font);
  const room = DENSITIES[density ?? 'normal'];
  const bars = Object.entries(BARS).flatMap(([name, selector]) => {
    const tone = TONES[components[name]?.tone ?? 'surface']?.(paletteOf({ primary, neutral, night }));
    return tone ? [...rule(`${LIGHT} ${selector}`, { color: 'var(--color-text-primary)', ...tone.light }), ...rule(`${DARK} ${selector}`, tone.dark)] : [];
  });
  const rules = [
    ...rule(LIGHT, {
      ...light,
      ...(radius && radius !== 'md' ? corners(RADII[radius]) : {}),
      ...(room ? distances(room.scale) : {}),
      ...(family ? { '--font-family': `${family.name ? `"${family.name}", ` : ''}system-ui, -apple-system, sans-serif` } : {}),
      ...tokens.light,
    }),
    ...rule(DARK, { ...dark, ...tokens.dark }),
    ...(primary ? Object.entries(FILLED).flatMap(([selector, fill]) => rule(selector, { 'background-color': `var(${fill})`, 'border-color': `var(${fill})`, color: 'var(--color-text-on-primary)' })) : []),
    ...(Object.keys(light).length ? Object.entries(REPAIRS).flatMap(([selector, declarations]) => rule(selector, declarations)) : []),
    ...(radius && radius !== 'md' ? rule('html .neuron-checkbox__box.neuron-checkbox__box', { 'border-radius': 'var(--radius-xs)' }) : []),
    // on a touch screen a finger needs its 44 px (src/index.css), whatever the density
    ...(room ? inside('@media (pointer: fine)', controls(room.field)) : []),
    ...componentRules(components),
    ...(components.chart?.palette === 'brand' ? [...rule(LIGHT, chartTokens(CHART_BRAND.light)), ...rule(DARK, chartTokens(CHART_BRAND.dark))] : []),
    ...bars,
  ];
  return rules.length ? `${rules.join('\n\n')}\n` : '';
}

// ── neudela's stylesheet ──

/** Colours it writes out → the step they belong to. */
const WRITTEN_OUT = {
  brand: { fdf7ed: 50, fff7ed: 50, fdf2e9: 100, e5963a: 400, df7e30: 500, ea580c: 500, c3571c: 600, '2e190e': 900, '1e1814': 950 },
  slate: { fafbfc: 25, f9fafb: 50, f8fafc: 50, f1f5f9: 100, e4e7ec: 200, e2e8f0: 200, d0d5dd: 300, cbd5e1: 300, '98a2b3': 400, '94a3b8': 400, 667085: 500, 475467: 600, 475569: 600, 344054: 700, 182230: 800, 101828: 900, '0f172a': 900, '111a2c': 900, '0b111e': 950 },
};

export function recoloured(css, theme) {
  const { primary, neutral = 'slate' } = wholeTheme(theme);
  const token = {
    ...(primary ? Object.fromEntries(Object.entries(WRITTEN_OUT.brand).map(([hex, step]) => [hex, `var(--brand-${step})`])) : {}),
    ...(neutral !== 'slate' ? Object.fromEntries(Object.entries(WRITTEN_OUT.slate).map(([hex, step]) => [hex, `var(--slate-${step})`])) : {}),
  };
  const inTokens = (value) => value.replace(/#([0-9a-f]{6})([0-9a-f]{2})?\b/gi, (written, hex, opacity) => {
    const name = token[hex.toLowerCase()];
    if (!name) return written;
    return opacity ? `color-mix(in srgb, ${name} ${Math.round((parseInt(opacity, 16) / 255) * 100)}%, transparent)` : name;
  });
  // a declaration of a token itself (--orange-600: #ea580c) stays what it is
  return Object.keys(token).length ? css.replace(/([;{]\s*)([a-z][a-z-]*\s*:)([^;{}]*)/gi, (_all, before, property, value) => `${before}${property}${inTokens(value)}`) : css;
}

/** neudela's stylesheet is written once for all of `themes`: with tokens wherever one of them changes the colour. */
export function paintedFor(themes) {
  const all = themes.map(wholeTheme);
  return { primary: all.find((t) => t.primary)?.primary, neutral: all.find((t) => (t.neutral ?? 'slate') !== 'slate')?.neutral };
}

// ── index.html ──

export function fontSheet(theme) {
  const family = fontOf(wholeTheme(theme).font);
  // Inter itself is in public/fonts; its files are only fetched where it is used
  return family?.stylesheet ?? (family?.name ? `https://fonts.googleapis.com/css2?family=${family.name.replaceAll(' ', '+')}:wght@400;500;600;700&display=swap` : null);
}

/** `icon` = the SVG of the tab, drawn in neudela's orange as long as nobody replaced it. */
export function themedPage(html, theme, icon = '') {
  const { primary, neutral } = wholeTheme(theme);
  const stylesheet = fontSheet(theme);
  let page = html;
  if (stylesheet) page = page.replace('</head>', () => `  <link rel="stylesheet" href="${stylesheet.replace(/&(?!amp;)/g, '&amp;')}" />\n  </head>`);
  if (primary && icon.includes(NEUDELA.brand[500])) {
    const { fill, on } = paletteOf({ primary, neutral }).light;
    const drawn = icon.trim().replaceAll(NEUDELA.brand[500], fill).replaceAll('#fff', on);
    page = page.replace(/(<link rel="icon"[^>]*href=")[^"]*"/, (_all, link) => `${link}data:image/svg+xml,${encodeURIComponent(drawn)}"`);
  }
  return page;
}

// ── contrast ──

/** Tokens written on each other: a text → the grounds it is on. White is what neudela writes on 500-700. */
const WRITTEN_ON = [
  ['--color-text-on-primary', ['--lab-fill', '--lab-fill-hover', '--lab-fill-active']],
  ['--color-text-primary', ['--color-bg-canvas', '--color-bg-surface', '--color-bg-subtle', '--color-bg-surface-hover', '--color-primary-light']],
  ['--color-text-secondary', ['--color-bg-canvas', '--color-bg-surface', '--color-bg-subtle', '--color-bg-surface-hover', '--color-primary-light']],
  ['--color-text-tertiary', ['--color-bg-canvas', '--color-bg-surface', '--color-bg-subtle', '--color-bg-surface-hover', '--color-primary-light']],
  ['--color-primary', ['--color-bg-canvas', '--color-bg-surface']],
  ['--color-primary-hover', ['--color-bg-canvas', '--color-bg-surface', '--color-bg-surface-hover', '--color-primary-light']],
  ['--color-nav-active-text', ['--color-bg-surface', '--color-nav-active-bg', '--color-primary-light']],
  [WHITE, ['--brand-500', '--brand-600', '--brand-700']],
];

/** The tokens of stylesheets, a later one on top of an earlier: { light, dark }, every var() filled in. */
export function tokensOf(sheets) {
  const light = {};
  const dark = {};
  for (const [, selector, body] of sheets.join('\n').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const mode = { ':root': light, ':root:root': light, '.dark-theme': dark, '.dark-theme.dark-theme': dark }[selector.trim()];
    if (mode) for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) mode[name] = value.trim();
  }
  const filled = (all) => {
    const value = (v, depth = 0) => (depth > 9 ? v : v.replace(/var\((--[\w-]+)(?:,\s*([^()]+))?\)/g, (_all, name, fallback) => value(all[name] ?? fallback ?? '', depth + 1)));
    return Object.fromEntries(Object.entries(all).map(([name, v]) => [name, value(v)]));
  };
  return { light: filled(light), dark: filled({ ...light, ...dark }) };
}

export function contrastProblems(sheets) {
  return Object.entries(tokensOf(sheets)).flatMap(([mode, tokens]) => WRITTEN_ON.flatMap(([text, grounds]) => grounds.flatMap((ground) => {
    const seen = (value = '') => (/^#[0-9a-f]{8}$/i.test(value) ? over(value.slice(0, 7), parseInt(value.slice(7), 16) / 255, tokens['--color-bg-surface']) : value.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3'));
    const [top, under] = [seen(tokens[text] ?? text), seen(tokens[ground])];
    // a value in another notation is the developer's own; it is not judged
    if (![top, under].every((v) => /^#[0-9a-f]{6}$/i.test(v))) return [];
    const ratio = contrast(top, under);
    return ratio >= AA - 0.005 ? [] : [`${mode}: ${text} on ${ground} has a contrast of ${ratio.toFixed(1)}, text needs ${AA}`];
  })));
}
