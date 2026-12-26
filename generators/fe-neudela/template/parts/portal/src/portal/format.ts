import { formatDateTime, LOCALE, formatNumber } from '../components/list-table/format';
import { CURRENCY, UNIT } from './components';

// Amounts as people write them: `Rp 12.500.000`, `3 pcs`, and from when until when.

const MONEY = new Map<string, Intl.NumberFormat>();
function moneyIn(currency: string): Intl.NumberFormat {
  const known = MONEY.get(currency);
  if (known) return known;
  let format: Intl.NumberFormat;
  try {
    // no cents where nobody writes them: IDR has two by its standard, and none in use
    format = new Intl.NumberFormat(LOCALE, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 });
  } catch {
    format = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 }); // no currency there is
  }
  MONEY.set(currency, format);
  return format;
}

const numberOf = (value: unknown): number | undefined => {
  const n = typeof value === 'string' && value.trim() === '' ? Number.NaN : Number(value);
  return value === undefined || value === null || Number.isNaN(n) ? undefined : n;
};

export function moneyText(value: unknown, unit?: unknown): string | undefined {
  const n = numberOf(value);
  return n === undefined ? undefined : moneyIn(String(unit || CURRENCY)).format(n);
}
const COMPACT = new Map<string, Intl.NumberFormat>();
/** `Rp 12,5 jt`, where there is no room for all of it. */
export function shortMoney(value: number, unit = CURRENCY): string {
  const format = COMPACT.get(unit) ?? COMPACT.set(unit, new Intl.NumberFormat(LOCALE, { style: 'currency', currency: unit, notation: 'compact', maximumFractionDigits: 1, minimumFractionDigits: 0 })).get(unit)!;
  return Math.abs(value) < 100_000 ? moneyIn(unit).format(value) : format.format(value);
}
export function amountText(value: unknown, unit?: unknown): string | undefined {
  const n = numberOf(value);
  return n === undefined ? undefined : `${formatNumber(n)} ${String(unit || UNIT)}`;
}
export function spanText(from: unknown, until: unknown): string | undefined {
  const [a, b] = [from, until].map((v) => (v ? formatDateTime(String(v)) : undefined));
  if (a && b) return `${a} – ${b}`;
  return a ?? b;
}
