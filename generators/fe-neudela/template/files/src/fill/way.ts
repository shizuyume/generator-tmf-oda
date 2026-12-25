import { useCallback, useEffect, useMemo, useRef } from 'react';
import { usePlace } from '../resource/place';

/** The places in a form besides its sections: before one starts, and the last look before it is sent. (No section has such a code: the first is no code at all, and `*` is nothing anybody would write.) */
export const START = '';
export const END = '*';

export interface Way {
  at: string;
  /** `replace`: Back does not return to where one is now. */
  open: (to: string, replace?: boolean) => void;
  /** Back to a place: the way one came, if one has been there already. */
  back: (to: string) => void;
}

/** The number the router gives every entry of the browser's history. */
const entry = (): number | undefined => (window.history.state as { idx?: number } | null)?.idx;

/** Where one is in the form. It is in the address, so the back button of the browser goes one section back. */
export function useWay(id: string): Way {
  const { place, go, listHref } = usePlace();
  const at = place.tab ?? START;
  // inside another app the address belongs to that app, and so does its history
  const ours = listHref !== undefined;
  /** Entry → what of this form is there. */
  const been = useRef(new Map<number, string>());
  useEffect(() => {
    const here = ours ? entry() : undefined;
    if (here !== undefined) been.current.set(here, at);
  }, [ours, at]);

  const open = useCallback((to: string, replace = false) => go({ id, form: 'fill', tab: to || undefined }, { replace }), [go, id]);
  const back = useCallback((to: string) => {
    const here = (ours && entry()) || 0;
    const there = Math.max(...[...been.current].filter(([n, what]) => n < here && what === to).map(([n]) => n));
    if (Number.isFinite(there)) window.history.go(there - here);
    else open(to, to === START);
  }, [open, ours]);
  return useMemo(() => ({ at, open, back }), [at, open, back]);
}
