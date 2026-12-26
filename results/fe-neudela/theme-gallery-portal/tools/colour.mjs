// Colours as the eye sees them: lightness (0-1), chroma and hue (OKLCH), so that two colours with the
// same lightness look equally light. And contrast, as WCAG counts it. Colours are written #rrggbb.

const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encoded = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const toHex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`;

export function luminance(hex) {
  const [r, g, b] = channels(hex).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 1 = no difference, 21 = black on white. Text needs 4.5. */
export function contrast(a, b) {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

/** What is seen of `top` with this opacity (0-1) on `under`. */
export function over(top, opacity, under) {
  const [t, u] = [channels(top), channels(under)];
  return toHex(t.map((v, i) => v * opacity + u[i] * (1 - opacity)));
}

export function toLch(hex) {
  const [r, g, b] = channels(hex).map(linear);
  const [l, m, s] = [
    0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b,
    0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
    0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b,
  ].map(Math.cbrt);
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(x, y), h: (Math.atan2(y, x) * 180) / Math.PI };
}

function toRgb(l, c, h) {
  const [x, y] = [c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
  const [p, q, r] = [
    l + 0.3963377774 * x + 0.2158037573 * y,
    l - 0.1055613458 * x - 0.0638541728 * y,
    l - 0.0894841775 * x - 1.291485548 * y,
  ].map((v) => v ** 3);
  return [
    4.0767416621 * p - 3.3077115913 * q + 0.2309699292 * r,
    -1.2684380046 * p + 2.6097574011 * q - 0.3413193965 * r,
    -0.0041960863 * p - 0.7034186147 * q + 1.707614701 * r,
  ];
}

/** The colour with these numbers; with less chroma where a screen cannot show that much. */
export function fromLch({ l, c, h }) {
  const shown = (chroma) => toRgb(l, chroma, h).every((v) => v > -1e-4 && v < 1.0001);
  let chroma = c;
  if (!shown(c)) {
    let [low, high] = [0, c];
    for (let i = 0; i < 14; i += 1) {
      chroma = (low + high) / 2;
      if (shown(chroma)) low = chroma;
      else high = chroma;
    }
    chroma = low;
  }
  return toHex(toRgb(l, chroma, h).map((v) => encoded(Math.max(0, v))));
}

/** The first shade that is right, going lighter (1) or darker (-1); `hex` itself when it already is. */
export function shift(hex, direction, right) {
  const { l, c, h } = toLch(hex);
  let shade = hex;
  for (let next = l; !right(shade) && next > 0 && next < 1; next += direction * 0.005) shade = fromLch({ l: next, c, h });
  return shade;
}
