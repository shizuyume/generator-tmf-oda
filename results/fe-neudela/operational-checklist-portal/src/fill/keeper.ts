import { ApiError } from '../service';
import type { ApiErrorKind } from '../service';
import { isEmpty } from './engine';
import type { Answer, Answers, FormProblem } from './engine';
import type { FillService, Saved } from './service';
import type { FillDocument, FillFile, StartedDocument } from './types';

/** So long after the last change it is kept. */
const PAUSE_MS = 1000;
/** Without an answer it is tried again after these times, and then after the last one again and again. */
const AGAIN_MS = [2_000, 4_000, 8_000, 15_000, 30_000];

/** It may well go right the next time. */
const PASSING: ApiErrorKind[] = ['network', 'timeout', 'unavailable', 'rate-limited', 'unexpected', 'unauthorized'];

/** What is filled in, as it is on screen. */
export interface Sheet {
  answers: Answers;
  files: Record<string, FillFile[]>;
  /** `kept`: the service has everything. `keeping`: it is on its way. `stuck`: it did not arrive, and is tried again. */
  state: 'kept' | 'keeping' | 'stuck';
  /** stuck: there is no connection; otherwise something is wrong with the service. */
  offline: boolean;
  /** When the service last kept something. */
  at: string | null;
  /** Something is on this screen only. */
  unsaved: boolean;
  /** Answers the service did not take as they are: they stay on this screen until they are changed. */
  refused: FormProblem[];
}

/** All that is filled in, as one text to compare. */
const contentOf = ({ answers, files }: Pick<Sheet, 'answers' | 'files'>) => JSON.stringify([
  Object.entries(answers).filter(([, value]) => !isEmpty(value)),
  Object.entries(files).map(([code, list]) => [code, list.map((f) => f.id)]).filter(([, ids]) => ids.length > 0),
].map((list) => list.sort(([a], [b]) => (a < b ? -1 : 1))));

interface Told {
  /** It was filled in elsewhere too: the newest is on screen now. */
  onNewer: () => void;
  /** The answers to these questions could not be kept as they are. */
  onRefused: (codes: string[]) => void;
  /** Nobody can go on with it, or somebody else does. */
  onStop: (reason: unknown) => void;
}

/**
 * Keeps what is filled in, in the service: only what changed, one request at a time, and it does not give up. What
 * was changed on another device meanwhile is taken over, with what was just typed here on top of it.
 */
export class Keeper {
  sheet: Sheet;
  private readonly listeners = new Set<() => void>();
  private readonly service: Pick<FillService, 'read' | 'save' | 'saveLast'>;
  private readonly told: Told;
  /** Forms that are not kept half done live on the screen alone, until they are sent. */
  private readonly drafts: boolean;
  private revision: string;
  /** Question → the number of its last change that the service does not have yet. */
  private readonly open = new Map<string, number>();
  private changes = 0;
  /** How often files came or went here. */
  private moves = 0;
  private busy = false;
  private tries = 0;
  private timer = 0;
  private closed = false;

  constructor(service: Pick<FillService, 'read' | 'save' | 'saveLast'>, { form, round, answers, files }: StartedDocument, told: Told) {
    this.service = service;
    this.told = told;
    this.drafts = form.drafts;
    this.revision = round.revision;
    this.sheet = { answers, files, state: 'kept', offline: false, at: round.savedAt, unsaved: false, refused: [] };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private show(is: Partial<Sheet>) {
    this.sheet = { ...this.sheet, ...is, unsaved: this.open.size > 0 };
    this.listeners.forEach((tell) => tell());
  }

  change(code: string, value: Answer | null) {
    this.changes += 1;
    this.open.set(code, this.changes);
    this.show({ answers: { ...this.sheet.answers, [code]: value }, refused: this.sheet.refused.filter((p) => p.path !== code), ...(this.drafts && this.sheet.state === 'kept' ? { state: 'keeping' } : {}) });
    this.later(PAUSE_MS);
  }

  setFiles(code: string, change: (files: FillFile[]) => FillFile[]) {
    this.moves += 1;
    this.show({ files: { ...this.sheet.files, [code]: change(this.sheet.files[code] ?? []) } });
  }

  private later(ms: number) {
    clearTimeout(this.timer);
    if (this.drafts && !this.closed) this.timer = window.setTimeout(() => { void this.keep(); }, ms);
  }

  /** What can be sent now: an answer that was refused waits until it is another one. */
  private pending(): Map<string, number> {
    return new Map([...this.open].filter(([code]) => !this.sheet.refused.some((p) => p.path === code)));
  }

  /** The answers with these codes; one that was taken away is null. */
  private only(codes: Iterable<string>): Answers {
    return Object.fromEntries([...codes].map((code) => [code, this.sheet.answers[code] ?? null]));
  }

  /** Sends what the service does not have yet. */
  async keep(): Promise<void> {
    clearTimeout(this.timer);
    const sent = this.pending();
    if (!this.drafts || this.closed || this.busy || sent.size === 0) return;
    this.busy = true;
    if (this.sheet.state === 'kept') this.show({ state: 'keeping' });
    try {
      this.arrived(sent, await this.service.save(this.only(sent.keys()), this.revision));
    } catch (err) {
      await this.failed(err, sent);
    }
    this.busy = false;
    // what was changed meanwhile
    if (this.pending().size > 0 && this.sheet.state !== 'stuck') this.later(PAUSE_MS / 4);
  }

  /** The page is left, or may be: whatever is open goes now, in a request that outlives it. */
  leave() {
    clearTimeout(this.timer);
    const sent = this.pending();
    if (!this.drafts || this.closed || sent.size === 0) return;
    this.service.saveLast(this.only(sent.keys())).then((saved) => this.arrived(sent, saved), (err) => this.failed(err, sent));
  }

  private arrived(sent: Map<string, number>, { savedAt, revision }: Saved) {
    for (const [code, change] of sent) if (this.open.get(code) === change) this.open.delete(code);
    this.tries = 0;
    this.revision = revision;
    this.show({ state: this.pending().size > 0 ? 'keeping' : 'kept', offline: false, at: savedAt });
  }

  private async failed(err: unknown, sent: Map<string, number>) {
    if (this.closed) return;
    const kind = err instanceof ApiError ? err.kind : 'unexpected';
    if (kind === 'modified') {
      try {
        this.take(await this.newest());
      } catch (again) {
        await this.failed(again, sent);
      }
    } else if (kind === 'validation' && err instanceof ApiError && err.problems?.some((p) => sent.has(p.path))) {
      // unless it has been changed since
      const wrong = err.problems.filter(({ path }) => sent.has(path) && sent.get(path) === this.open.get(path));
      this.sheet = { ...this.sheet, refused: [...this.sheet.refused, ...wrong.map(({ path, code = 'type', params }) => ({ path, code, params }))] };
      // the others are kept without them
      const others = this.pending().size > 0;
      this.show({ state: others ? 'keeping' : 'kept' });
      if (others) this.later(PAUSE_MS / 4);
      if (wrong.length > 0) this.told.onRefused(wrong.map((p) => p.path));
    } else if (PASSING.includes(kind)) {
      this.show({ state: 'stuck', offline: kind === 'network' });
      this.later(AGAIN_MS[Math.min(this.tries, AGAIN_MS.length - 1)]);
      this.tries += 1;
    } else {
      this.stop();
      this.told.onStop(err);
    }
  }

  /** The newest from the service; read once more when a file came or went here while it was on its way. */
  private async newest(): Promise<FillDocument> {
    const before = this.moves;
    const newest = await this.service.read();
    return this.moves === before ? newest : this.newest();
  }

  /** The service did not take these answers when the whole was sent. */
  refuse(refused: FormProblem[]) {
    this.show({ refused });
  }

  /** Puts the newest from the service on screen, with what is only here on top, and tells when that is something else. */
  private take(newest: FillDocument) {
    if (this.closed) return;
    if (!newest.may.includes('fill') || !newest.round) {
      this.stop();
      this.told.onStop(newest);
      return;
    }
    const was = contentOf(this.sheet);
    this.revision = newest.round.revision;
    // a photo that was taken here is shown from here
    const own = new Map(Object.values(this.sheet.files).flat().map((f) => [f.id, f]));
    this.show({
      answers: { ...newest.answers, ...this.only(this.open.keys()) },
      files: Object.fromEntries(Object.entries(newest.files).map(([code, files]) => [code, files.map((f) => own.get(f.id) ?? f)])),
      at: newest.round.savedAt,
    });
    if (contentOf(this.sheet) !== was) this.told.onNewer();
  }

  /** Somebody comes back to the page, or is about to send: is there something newer, from another device? */
  async refresh(): Promise<void> {
    if (this.closed || this.busy || this.sheet.state === 'stuck' || this.pending().size > 0) return this.keep();
    const before = this.changes;
    try {
      const newest = await this.newest();
      if (this.changes === before && !this.busy) this.take(newest);
    } catch {
      // then it stays as it is; saving will tell if something is wrong
    }
    return undefined;
  }

  /** There is a connection again, or somebody has signed in again. */
  again = () => {
    this.tries = 0;
    void this.keep();
  };

  stop() {
    this.closed = true;
    clearTimeout(this.timer);
  }

  /** Sending did not work: what is on screen is kept again. */
  resume() {
    this.closed = false;
    if (this.pending().size > 0) this.later(PAUSE_MS);
  }
}
