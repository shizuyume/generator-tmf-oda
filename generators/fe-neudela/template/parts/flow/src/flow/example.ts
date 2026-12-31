import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, isAborted } from '../service/api';
import { contains } from '../service/jsonpath';
import { nameOf } from './names';
import { isEmpty } from './rules.mjs';
import { recordsOf } from './service';
import { aboutOf, named, resourceOf } from './sources';
import type { Ctx } from './say';
import type { Compare, Field, When } from './types';
import { readsOfStart } from './uses';
import { SCREEN } from './words';

// Something real to look at a flow with: a record of what starts it, read with the rights of whoever puts the flow
// together. Or a made-up one, with nothing in it but what this flow reads.

export interface Example {
  name: string;
  /** As its API has it: what a trial begins with. */
  raw: Record<string, any>;
  /** By the names of the catalog: `start.total`. */
  data: { start: Record<string, any> };
  own?: boolean;
}

/** Writes at the place of a field: `relatedParty[role=Customer].partyOrPartyRole`. */
export function putAt(record: Record<string, any>, place: string, value: unknown): void {
  const steps = [...place.matchAll(/([^.[\]]+)(?:\[(?:(\d*)|([^\]=]+)=([^\]]+))\])?(?:\.|$)/g)];
  let into: any = record;
  steps.forEach(([, key, index, name, is], i) => {
    const last = i === steps.length - 1;
    if (index === undefined && !name) {
      if (last) into[key] = value;
      else into = into[key] ??= {};
      return;
    }
    const rows: any[] = (into[key] ??= []);
    let row = name ? rows.find((r) => String(r?.[name]) === is) : rows[Number(index || 0)];
    if (!row) { row = name ? { [name]: is } : {}; rows.push(row); }
    if (last) Object.assign(row, value);
    else into = row;
  });
}

/** What a rule about the start asks for: a made-up example should begin the flow. */
function wanted(when: When | undefined): Record<string, unknown> {
  if (!when || 'any' in when || 'where' in when) return {};
  const parts = 'all' in when ? when.all : [when];
  return Object.assign({}, ...parts.map((c) => ('field' in c && typeof (c as Compare).is === 'string' ? { [c.field.replace(/^start\./, '')]: (c as Compare).is } : {})));
}

function madeUp(field: Field, currency: string, inside: string[]): unknown {
  switch (field.type) {
    case 'number': case 'integer': return field.min && field.min > 1 ? field.min : 1;
    case 'boolean': return true;
    case 'date': return new Date().toISOString().slice(0, 10);
    case 'datetime': return new Date().toISOString();
    case 'choice': return field.options?.[0]?.value;
    case 'money': return { value: 1_000_000, unit: currency };
    case 'quantity': return { amount: 1, units: 'pcs' };
    case 'reference': case 'record': return { id: 'contoh', name: `${field.title} (${SCREEN.trial.example.toLowerCase()})` };
    case 'list': return [Object.fromEntries(Object.entries(field.of ?? {}).filter(([k]) => inside.length === 0 || inside.some((x) => x === k || x.startsWith(`${k}.`))).map(([k, f]) => [k, madeUp(f, currency, [])]))];
    default: return SCREEN.trial.example;
  }
}

/** The fields of what starts the flow, as far as the flow reads them. */
export function fieldsRead(ctx: Ctx): [string, Field][] {
  const { event, manual } = ctx.graph.document.start ?? {};
  const fields: Record<string, Field> = event ? resourceOf(ctx.catalog, aboutOf(event))?.fields ?? {} : Object.fromEntries((manual?.ask ?? []).map((a) => [a.name, { ...a, title: a.title ?? a.name } as Field]));
  const read = readsOfStart(ctx);
  return Object.entries(fields).filter(([k]) => manual || read.some((r) => r === k || r.startsWith(`${k}.`) || r.startsWith(`${k}[`)));
}

/** An example of nothing but values: `values` by the names of the catalog. */
export function exampleFrom(ctx: Ctx, values: Record<string, any>): Example {
  const { event } = ctx.graph.document.start ?? {};
  const all = Object.fromEntries(fieldsRead(ctx));
  const raw: Record<string, any> = { id: 'contoh' };
  for (const [name, field] of Object.entries(all)) {
    if (isEmpty(values[name])) continue;
    if (!event) raw[name] = values[name];
    else if (field.type === 'list') putAt(raw, field.at ?? name, (values[name] as Record<string, any>[]).map((row) => { const r = {}; for (const [k, f] of Object.entries(field.of ?? {})) if (row[k] !== undefined) putAt(r, f.at ?? k, row[k]); return r; }));
    else putAt(raw, field.at ?? name, values[name]);
  }
  return { name: SCREEN.trial.own, raw, data: { start: event ? named(raw, resourceOf(ctx.catalog, aboutOf(event))?.fields ?? {}) : raw }, own: true };
}
export function ownExample(ctx: Ctx): Record<string, any> {
  const read = readsOfStart(ctx);
  const must = wanted(ctx.graph.document.start?.when);
  return Object.fromEntries(fieldsRead(ctx).map(([name, field]) => [name, must[name] ?? madeUp(field, ctx.currency, read.filter((r) => r.startsWith(`${name}.`)).map((r) => r.slice(name.length + 1)))]));
}

export interface Examples {
  record: Example | null;
  all: Example[];
  state: 'loading' | 'ready' | 'denied' | 'failed' | 'none';
  pick: (example: Example) => void;
  search: (words: string) => void;
  /** What is tried: "Pesanan". */
  of: string;
}

export function useExample(ctx: Ctx, on: boolean): Examples {
  const { event } = ctx.graph.document.start ?? {};
  const about = event ? aboutOf(event) : undefined;
  const resource = resourceOf(ctx.catalog, about);
  const [words, setWords] = useState('');
  const [found, setFound] = useState<{ about?: string; raw: Record<string, any>[]; state: Examples['state'] }>({ raw: [], state: 'loading' });
  const [picked, setPicked] = useState<{ about?: string; raw?: Record<string, any>; own?: Record<string, any> } | null>(null);

  useEffect(() => {
    if (!on || !about || !resource) return undefined;
    const request = new AbortController();
    // the newest first, where there is a moment to tell by
    const moments = Object.entries(resource.fields).filter(([k, f]) => f.type === 'datetime' && /creat|made|date|at$/i.test(k));
    const newest = moments.find(([k]) => /creat|made/i.test(k)) ?? moments[0];
    const first = [resource.nameField].flat()[0];
    const place = first && (resource.fields[first]?.at ?? first);
    const params = { offset: 0, limit: 10, ...(words && place ? { filter: `$[?(${contains(place, words)})]` } : {}) };
    const read = (more: Record<string, string>) => recordsOf(about.split('.')[0], resource, { ...params, ...more }, request.signal);
    const timer = setTimeout(() => {
      read(newest ? { sort: `-${newest[1].at ?? newest[0]}` } : {})
        .catch((err: unknown) => (err instanceof ApiError && err.kind === 'validation' ? read({}) : Promise.reject(err)))
        .then((raw) => setFound({ about, raw, state: raw.length ? 'ready' : 'none' }))
        .catch((err: unknown) => { if (!isAborted(err)) setFound({ about, raw: [], state: err instanceof ApiError && (err.kind === 'forbidden' || err.kind === 'not-found') ? 'denied' : 'failed' }); });
    }, words ? 300 : 0);
    return () => { clearTimeout(timer); request.abort(); };
  }, [on, about, resource, words]);

  const exampleOf = useCallback((raw: Record<string, any>): Example => ({ name: resource ? nameOf(raw, resource) : String(raw.id), raw, data: { start: named(raw, resource?.fields ?? {}) } }), [resource]);
  const all = useMemo(() => (found.about === about ? found.raw.map(exampleOf) : []), [found, about, exampleOf]);
  const record = useMemo(() => {
    if (picked && picked.about === about) return picked.raw ? exampleOf(picked.raw) : exampleFrom(ctx, picked.own ?? {});
    // the first one that would start this flow
    return all[0] ?? null;
  }, [picked, about, all, exampleOf, ctx]);
  const pick = useCallback((e: Example) => setPicked({ about, ...(e.own ? { own: e.data.start } : { raw: e.raw }) }), [about]);
  return { record, all, state: !about ? 'none' : found.about === about ? found.state : 'loading', pick, search: setWords, of: resource?.title ?? '' };
}
