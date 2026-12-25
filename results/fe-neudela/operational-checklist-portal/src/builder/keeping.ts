// A form keeps itself while it is put together: what differs from what the service has is sent a moment after the
// last change, one request at a time. When somebody else has changed the form as well, nothing is sent until the
// user has decided.

import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Definition } from '../fill/engine';
import { refusalOf } from '../resource/refusal';
import type { BuilderConfig, ResourceService } from '../resource/types';
import { ApiError } from '../service';
import type { ApiErrorKind } from '../service';
import { changes, codesFor, read, written } from './definition';

type Rec = Record<string, any>;

/** Nobody is typing any more. */
const PAUSE_MS = 1_000;
/** The service could not be reached: another try. */
const AGAIN_MS = 5_000;
/** It may well work a little later. */
const PASSING: ApiErrorKind[] = ['network', 'timeout', 'unavailable', 'rate-limited', 'unexpected', 'unauthorized'];

export type KeepState =
  /** Everything is with the service. */
  | { kind: 'kept' }
  | { kind: 'waiting' }
  | { kind: 'sending' }
  /** It goes on trying. */
  | { kind: 'unreachable' }
  /** Somebody else has changed the form; this is how it is now. */
  | { kind: 'changed'; theirs: Rec }
  /** `stale` = the form can no longer be changed at all, or is not there any more. */
  | { kind: 'refused'; message: string; stale: boolean };

export class Keeping {
  state: KeepState = { kind: 'kept' };
  /** The record as the service has it. */
  record: Rec;
  /** When the last change got there. */
  savedAt: Date | null = null;
  /** Something on screen is not with the service yet, or nobody knows whether it is. */
  dirty = false;
  private there: Definition;
  /** Sent, and no answer came: each of them may be what the service has now. */
  private unsure: Definition[] = [];
  private now: Definition;
  private readonly made = new Map<string, string>();
  private timer = 0;
  private running: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly service: ResourceService;
  private readonly builder: BuilderConfig;

  constructor(service: ResourceService, builder: BuilderConfig, record: Rec, now: Definition) {
    this.service = service;
    this.builder = builder;
    this.record = record;
    this.now = now;
    this.there = written(read(record, builder.lists));
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private set(state: KeepState) {
    this.state = state;
    this.listeners.forEach((tell) => tell());
  }

  private look() { this.dirty = this.unsure.length > 0 || changes(this.there, this.mine, this.builder.lists) !== null; }

  /** Kept, unless something has been changed since it was sent. */
  private goOn() {
    this.look();
    this.set({ kind: this.dirty ? 'waiting' : 'kept' });
  }

  /** The form on screen. */
  show(d: Definition) {
    if (d === this.now) return;
    this.now = d;
    const { state } = this;
    const over = state.kind === 'changed' || (state.kind === 'refused' && state.stale);
    if (over || state.kind === 'sending' || state.kind === 'unreachable') this.look();
    else this.goOn();
    if (this.dirty && !over) this.later(PAUSE_MS);
  }

  /** What was added has its words now: they make its code, and it keeps that. */
  settle(code: string) {
    const own = codesFor(this.now, this.made).get(code);
    const { sections, fields, options } = this.now;
    const words = sections.find((s) => s.code === code)?.name ?? fields.find((f) => f.code === code)?.label ?? options.find((o) => o.value === code)?.label;
    if (own && words?.trim()) this.made.set(code, own);
  }

  /** The path of a problem the service found, `field.sisa_tisu`, with the code the question has on screen. */
  shownAs(path: string): string {
    const [, kind, code] = /^(section|field)\.(.*)$/s.exec(path) ?? [];
    if (!kind) return path;
    const here = kind === 'section' ? this.now.sections : this.now.fields;
    const added = [...codesFor(this.now, this.made)].find(([number, own]) => own === code && here.some((x) => x.code === number));
    return `${kind}.${added?.[0] ?? code}`;
  }

  private later(ms: number) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { void this.flush(); }, ms);
  }

  stop() { clearTimeout(this.timer); }

  /** Sends what is not there yet, without waiting. true = everything is with the service. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    while (this.running || (this.dirty && this.state.kind !== 'changed')) {
      this.running ??= this.send().finally(() => { this.running = null; });
      await this.running;
      if (['unreachable', 'changed', 'refused'].includes(this.state.kind)) return false;
    }
    return !this.dirty;
  }

  private async send() {
    const to = this.mine;
    const { lists } = this.builder;
    const body = changes(this.there, to, lists);
    this.set({ kind: 'sending' });
    if (!body) {
      await this.refresh();
      return;
    }
    if (changes(this.unsure.at(-1) ?? this.there, to, lists)) this.unsure.push(to);
    try {
      this.has(await this.service.patch!(String(this.record.id), body, this.record) as Rec, to);
    } catch (err) {
      if (err instanceof ApiError && err.kind === 'modified') await this.refresh();
      else this.failed(err);
    }
  }

  private has(record: Rec, there: Definition) {
    this.record = record;
    this.there = there;
    this.unsure = [];
    this.savedAt = new Date();
    this.goOn();
  }

  private failed(err: unknown) {
    if (err instanceof ApiError && !PASSING.includes(err.kind)) this.set({ kind: 'refused', ...refusalOf(err) });
    else if (this.dirty) {
      this.set({ kind: 'unreachable' });
      this.later(AGAIN_MS);
    } else this.set({ kind: 'kept' });
  }

  /** The record may have another revision than the one that was seen: who changed what? */
  async refresh() {
    let record: Rec;
    try {
      record = await this.service.get!(String(this.record.id));
    } catch (err) {
      this.failed(err);
      return;
    }
    const { draft, lists } = this.builder;
    const there = written(read(record, lists));
    // it was this screen and only the answer got lost, or it was another attribute of the record
    const known = [...this.unsure, this.there].find((x) => !changes(there, x, lists));
    if (record[draft.field] !== draft.value) this.failed(new ApiError('forbidden', '', { problem: 'status' }));
    else if (known) this.has(record, known);
    else this.set({ kind: 'changed', theirs: record });
  }

  /** The form on screen as it would be sent. */
  get mine() { return written(this.now, this.made); }

  /** The user has decided. Their version is shown first (show); mine is sent over it. */
  settleWith(theirs: Rec) {
    this.record = theirs;
    this.there = written(read(theirs, this.builder.lists));
    this.unsure = [];
    this.goOn();
    if (this.dirty) void this.flush();
  }
}

/** Keeps the form on screen; `on` = it can be changed. */
export function useKeeping(service: ResourceService, builder: BuilderConfig, record: Rec, definition: Definition, on: boolean): Keeping {
  const [keeping] = useState(() => new Keeping(service, builder, record, definition));
  useSyncExternalStore(keeping.subscribe, () => keeping.state);
  useEffect(() => { if (on) keeping.show(definition); }, [keeping, definition, on]);
  useEffect(() => {
    const now = () => { if (keeping.dirty) void keeping.flush(); };
    const away = () => { if (document.hidden) now(); };
    window.addEventListener('online', now);
    document.addEventListener('visibilitychange', away);
    return () => {
      window.removeEventListener('online', now);
      document.removeEventListener('visibilitychange', away);
      keeping.stop();
    };
  }, [keeping]);
  return keeping;
}
