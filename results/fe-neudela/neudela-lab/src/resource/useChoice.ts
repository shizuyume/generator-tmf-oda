import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useWatch } from 'react-hook-form';
import type { Control } from 'react-hook-form';
import { TEXT } from '../text';
import { at } from './expr';
import { FormScope } from './formScope';
import type { FieldConfig, LookupFn, RefFieldConfig } from './types';
import type { LookupState } from './useLookups';
import type { Values } from './values';

// A choice that follows another one: the floors of the building that is chosen, the people who can do the
// work there. The service knows what goes together and only offers that (`choiceFor`, be-go/docs/app-contract.md, 5);
// here is what the rest of the form says so far, and what becomes of a choice when that changes.

/** The fields with what their choices need to know that is not in the form: the step it is for, and other relations of the record. */
export const withGiven = (fields: FieldConfig[], given: (name: string) => string | undefined, step?: string): FieldConfig[] => fields.map((f) => {
  if (f.kind !== 'ref' || !f.choice) return f;
  const known = f.choice.with.flatMap((name) => { const id = given(name); return id ? [[name, id]] : []; });
  return { ...f, choice: { ...f.choice, ...(step ? { step } : {}), given: { ...f.choice.given, ...Object.fromEntries(known) } } };
});

const NONE: LookupState = { options: [], loading: false, error: null };

export function useChoice({ control, field: { name, choice }, search, picked, clear }: Readonly<{
  control: Control<Values>;
  field: RefFieldConfig;
  search: LookupFn;
  /** The id that is chosen. */
  picked: string;
  clear: () => void;
}>) {
  const { opened } = useContext(FormScope);
  const others = choice?.with ?? [];
  const watched = useWatch({ control, name: others.map((other) => `${other}.id`), disabled: !choice }) as unknown[];
  const kept = (other: string) => (opened && choice?.kept?.includes(other) ? at(opened, `${other}.id`) : undefined);
  const known = others.map((other, i) => String(watched?.[i] || choice?.given?.[other] || kept(other) || ''));
  const said = known.join('\n');
  const step = choice?.step ?? (opened ? 'update' : 'create');
  const params = useMemo(() => (choice ? {
    choiceFor: `${choice.of}.${step}.${name}`,
    ...Object.fromEntries(others.flatMap((other, i) => (known[i] ? [[`choiceWith.${other}`, known[i]]] : []))),
  } : undefined), [choice?.of, step, name, said]); // eslint-disable-line react-hooks/exhaustive-deps
  const missing = (choice?.first ?? []).filter((f) => !known[others.indexOf(f.name)]);
  const waits = missing.length > 0;

  const [first, setFirst] = useState<LookupState>({ ...NONE, loading: true });
  const [emptied, setEmptied] = useState(false);
  useEffect(() => { if (picked) setEmptied(false); }, [picked]);

  useEffect(() => {
    if (!params) return undefined;
    if (waits) {
      setFirst(NONE);
      return undefined;
    }
    const request = new AbortController();
    setFirst({ ...NONE, loading: true });
    search('', request.signal, { params }).then(
      (options) => { if (!request.signal.aborted) setFirst({ options, loading: false, error: null }); },
      (err: unknown) => { if (!request.signal.aborted) setFirst({ ...NONE, error: err instanceof Error ? err.message : TEXT.lookup.failed }); },
    );
    return () => request.abort();
  }, [search, params, waits]);

  // something it depends on has changed: what is chosen stays if it still goes with that. What a record had, next to what
  // it had, is no question: it may well be something nobody could choose now.
  const before = useRef(said);
  useEffect(() => {
    if (!params || before.current === said) return undefined;
    before.current = said;
    const asItWas = !!opened && at(opened, `${name}.id`) === picked && others.every((other, i) => String(at(opened, `${other}.id`) ?? '') === known[i]);
    if (!picked || asItWas) return undefined;
    const empty = () => { setEmptied(true); clear(); };
    if (waits) {
      empty();
      return undefined;
    }
    const request = new AbortController();
    // when the service cannot say it now, it will on saving
    search('', request.signal, { params, id: picked }).then((found) => { if (!request.signal.aborted && found.length === 0) empty(); }, () => {});
    return () => request.abort();
    // only when one of the others changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [said]);

  const searchThese = useCallback<LookupFn>((query, signal) => search(query, signal, { params }), [search, params]);
  if (!choice) return undefined;
  const note = emptied ? TEXT.lookup.emptied : undefined;
  return {
    lookup: first,
    search: searchThese,
    /** What has to be chosen before. */
    waitsFor: waits ? TEXT.lookup.first(missing.map((f) => f.label)) : undefined,
    note,
    none: known.some(Boolean) ? [note, TEXT.lookup.noneFits].filter(Boolean).join(' ') : undefined,
  };
}
