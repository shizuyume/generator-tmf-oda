// A flow keeps itself while it is put together: what is on screen is sent a moment after the last change, one
// request at a time. When somebody else has changed the flow as well, both are brought together step by step, and
// only what both have changed in another way is asked about. A copy stays on this device until the service has it.

import { ApiError } from '../service/api';
import type { ApiErrorKind } from '../service/api';
import { equal, merge } from './compare';
import type { Clash, Difference } from './compare';
import type { Kinds } from './kinds';
import type { Draft, FlowDocument, Person, Problem } from './types';

/** Nobody is typing any more. */
export const PAUSE_MS = 1_000;
/** The service could not be reached: another try. */
export const AGAIN_MS = 5_000;
/** It may well work a little later. */
const PASSING: ApiErrorKind[] = ['network', 'timeout', 'unavailable', 'rate-limited', 'unexpected', 'unauthorized'];

export type KeepState =
  /** Everything is with the service. */
  | { kind: 'kept' }
  | { kind: 'waiting' }
  | { kind: 'sending' }
  /** It goes on trying. */
  | { kind: 'unreachable' }
  /** Somebody else has changed the same things. Nothing is sent until it is said which of them go on. */
  | { kind: 'clash'; document: FlowDocument; clashes: Clash[]; took: Difference[]; who?: Person | null; theirs: Draft }
  /** `right` = it may no longer be changed by this person, or the flow is gone. */
  | { kind: 'refused'; error: unknown; right: boolean };

/** What the service answered to the last save. */
export interface Answer { differs: boolean; problems: Problem[] }

export interface Service {
  /** The draft; what comes back is also what the next save is based on. */
  read: () => Promise<Draft>;
  write: (document: FlowDocument, seen: object) => Promise<Answer>;
}
/** What was not sent yet, on this device. */
export interface Copy { base: FlowDocument; mine: FlowDocument; at: string }
export interface Store { get: () => Copy | null; set: (copy: Copy | null) => void }

/** What the other one changed was put into what is on screen. */
export type Brought = (document: FlowDocument, took: Difference[], who?: Person | null) => void;

export class Keeping {
  state: KeepState = { kind: 'kept' };
  savedAt: Date | null = null;
  /** Something on screen is not with the service yet. */
  dirty = false;
  /** What the service found in what it has now. */
  answer: Answer | null = null;
  /** There is a copy of an earlier visit that somebody still has to decide about: it is not written over. */
  waiting = false;
  about: FlowDocument;
  brought: Brought = () => {};
  /** The version the draft goes on from, and the newest there is. */
  draft: Draft;
  private there: FlowDocument;
  private now: FlowDocument;
  /** The answer the next save is based on. */
  private seen: object;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly service: Service;
  private readonly store: Store;
  private readonly kinds?: Kinds;
  private readonly pause: number;
  private readonly again: number;

  constructor({ draft, now = draft.document, service, store, kinds, pause = PAUSE_MS, again = AGAIN_MS }: { draft: Draft; now?: FlowDocument; service: Service; store: Store; kinds?: Kinds; pause?: number; again?: number }) {
    this.draft = draft;
    this.there = draft.document;
    this.about = draft.document;
    this.seen = draft;
    this.now = now;
    this.service = service;
    this.store = store;
    this.kinds = kinds;
    this.pause = pause;
    this.again = again;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private set(state: KeepState) {
    this.state = state;
    this.listeners.forEach((tell) => tell());
  }

  private look() {
    this.dirty = !equal(this.now, this.there);
    if (!this.waiting) this.store.set(this.dirty ? { base: this.there, mine: this.now, at: new Date().toISOString() } : null);
  }

  /** What a request about the draft is based on. */
  get basis(): object { return this.seen; }

  /** What the service finds in the draft as it was opened; a save has a newer answer. */
  opened(problems: Problem[]) {
    if (this.answer || this.dirty) return;
    this.answer = { differs: false, problems };
    this.about = this.there;
    this.set({ ...this.state });
  }

  /** What the service found when it was asked for something else than a save. */
  found(problems: Problem[]) {
    this.answer = { differs: true, ...this.answer, problems };
    this.about = this.there;
    this.set({ ...this.state });
  }

  /** The flow on screen. */
  show(d: FlowDocument) {
    if (d === this.now) return;
    this.now = d;
    this.look();
    const { kind } = this.state;
    if (kind === 'clash' || (kind === 'refused' && this.state.kind === 'refused' && this.state.right)) return;
    if (kind !== 'sending' && kind !== 'unreachable') this.set({ kind: this.dirty ? 'waiting' : 'kept' });
    if (this.dirty) this.later(this.pause);
  }

  private later(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, ms);
  }

  stop() { clearTimeout(this.timer); }

  /** Sends what is not there yet, without waiting. true = everything is with the service. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    while (this.running || (this.dirty && this.state.kind !== 'clash')) {
      this.running ??= this.send().finally(() => { this.running = null; });
      await this.running;
      if (['unreachable', 'clash', 'refused'].includes(this.state.kind)) return false;
    }
    return !this.dirty;
  }

  private async send() {
    const to = this.now;
    this.set({ kind: 'sending' });
    try {
      const answer = await this.service.write(to, this.seen);
      this.seen = answer;
      this.there = to;
      this.about = to;
      this.answer = answer;
      this.savedAt = new Date();
      this.look();
      this.set({ kind: this.dirty ? 'waiting' : 'kept' });
    } catch (err) {
      if (err instanceof ApiError && err.kind === 'modified') await this.refresh();
      else this.failed(err);
    }
  }

  private failed(err: unknown) {
    if (err instanceof ApiError && !PASSING.includes(err.kind)) this.set({ kind: 'refused', error: err, right: err.kind === 'forbidden' || err.kind === 'not-found' });
    else if (this.dirty) {
      this.set({ kind: 'unreachable' });
      this.later(this.again);
    } else this.set({ kind: 'kept' });
  }

  /** The draft may have been changed by somebody else, or on another screen: what is in it now? */
  async refresh(): Promise<void> {
    let theirs: Draft;
    try {
      theirs = await this.service.read();
    } catch (err) {
      this.failed(err);
      return;
    }
    this.draft = theirs;
    // it was this screen, and only the answer got lost
    if (equal(theirs.document, this.there) || equal(theirs.document, this.now)) {
      this.has(theirs, this.now, []);
      return;
    }
    const { document, clashes, took } = merge(this.there, this.now, theirs.document, this.kinds);
    if (clashes.length) this.set({ kind: 'clash', document, clashes, took, who: theirs.changedBy, theirs });
    else this.has(theirs, document, took);
  }

  /** What the service has, and what is on screen now. */
  private has(theirs: Draft, now: FlowDocument, took: Difference[]) {
    this.seen = theirs;
    this.there = theirs.document;
    const other = !equal(now, this.now);
    this.now = now;
    this.look();
    this.set({ kind: this.dirty ? 'waiting' : 'kept' });
    if (other) this.brought(now, took, theirs.changedBy);
    if (this.dirty) this.later(0);
  }

  /** It was said what goes on where both had changed the same. */
  settle(document: FlowDocument) {
    if (this.state.kind !== 'clash') return;
    const { theirs, took } = this.state;
    this.has(theirs, document, took);
  }
}
