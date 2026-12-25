import { useEffect, useReducer } from 'react';

/** The whole seconds until a moment, counted down; 0 when it is over, or when there is none. */
export function useSecondsTo(moment: number | undefined): number {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!moment) return undefined;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [moment]);
  return moment ? Math.max(0, Math.ceil((moment - Date.now()) / 1000)) : 0;
}
