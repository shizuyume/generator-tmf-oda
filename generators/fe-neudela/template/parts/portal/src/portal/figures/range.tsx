import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { THEME_STORAGE_KEY } from '../../app/shell';
import { WORDS } from '../text';

// How far back the figures of the Overview look. One choice for all of them, so that they can be read together.

export const RANGES = [7, 30, 90];
const USUAL = 30;
/** Asked for when it is needed: the shell, which has this name, imports the Overview. */
const key = () => `${THEME_STORAGE_KEY}:range`;

function remembered(): number {
  try {
    const days = Number(localStorage.getItem(key()));
    return RANGES.includes(days) ? days : USUAL;
  } catch {
    return USUAL;
  }
}

const RangeContext = createContext<{ days: number; choose: (days: number) => void }>({ days: USUAL, choose: () => {} });

export function RangeProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [days, setDays] = useState(remembered);
  const choose = useCallback((next: number) => {
    setDays(next);
    try { localStorage.setItem(key(), String(next)); } catch { /* it lasts as long as the page */ }
  }, []);
  return <RangeContext.Provider value={useMemo(() => ({ days, choose }), [days, choose])}>{children}</RangeContext.Provider>;
}

export const useRange = () => useContext(RangeContext).days;

export function RangePicker() {
  const { days, choose } = useContext(RangeContext);
  return (
    <div className="fg-range" role="radiogroup" aria-label={WORDS.figures.range}>
      {RANGES.map((n) => (
        <label key={n} className={n === days ? 'is-on' : undefined}>
          <input type="radio" name="range" value={n} checked={n === days} onChange={() => choose(n)} />
          {WORDS.figures.days(n)}
        </label>
      ))}
    </div>
  );
}

/** What the figures of so many days are shown in: a quarter day by day is no picture. */
export const periodsOf = (days: number): { per: 'day' | 'week' | 'month'; last: number } => (days <= 45 ? { per: 'day', last: days } : days <= 200 ? { per: 'week', last: Math.round(days / 7) } : { per: 'month', last: Math.round(days / 30) });
