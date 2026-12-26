import { useCallback, useEffect, useRef, useState } from 'react';
import type { LookupOption } from '../service/lookupService';
import { TEXT } from '../text';
import type { LookupFn } from './types';

export interface LookupState {
  options: LookupOption[];
  loading: boolean;
  /** The lookup failed (service unconfigured / unavailable): its friendly message. */
  error: string | null;
}

const IDLE: LookupState = { options: [], loading: false, error: null };

/**
 * State of the lookups a form picks from, by key: the first page every picker shows before
 * anything is typed (typed searches go to the lookup from the picker itself,
 * components/form/LookupPicker). They load when the form first opens; opening it again retries
 * the ones that failed.
 */
export function useLookups(lookups: Record<string, LookupFn>, keys: string[], open: boolean) {
  const [state, setState] = useState<Record<string, LookupState>>({});
  const stateRef = useRef(state);
  stateRef.current = state;

  const run = useCallback((key: string) => {
    setState((s) => ({ ...s, [key]: { ...(s[key] ?? IDLE), loading: true } }));
    lookups[key]('')
      .then((options) => setState((s) => ({ ...s, [key]: { options, loading: false, error: null } })))
      .catch((err: unknown) => setState((s) => ({
        ...s,
        [key]: { options: [], loading: false, error: err instanceof Error ? err.message : TEXT.lookup.failed },
      })));
  }, [lookups]);

  const wanted = keys.join();
  useEffect(() => {
    if (!open || !wanted) return;
    for (const key of wanted.split(',')) {
      const known = stateRef.current[key];
      if (!known || known.error) run(key);
    }
  }, [open, wanted, run]);

  const get = (key: string): LookupState => state[key] ?? IDLE;
  return { get };
}
