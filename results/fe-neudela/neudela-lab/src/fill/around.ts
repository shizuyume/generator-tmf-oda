import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { refusalOf } from '../resource/refusal';
import { WORDS as RECORD } from '../resource/text';
import { ApiError } from '../service';
import { UnreadablePicture, shrinkPicture } from '../service/picture';
import { isPicture, sizeSaid } from './said';
import { WORDS } from './text';

// What belongs to a form while it is filled in and is no answer yet: files on their way, a signature that has been
// drawn but not used, and what somebody who checked the work said about a question. A form alone keeps its own; a
// screen that shows one section after the other keeps it for all of them.

/** A file from the moment it is chosen until it has arrived. */
export interface Upload {
  key: string;
  /** The question it answers. */
  code: string;
  name: string;
  /** What is seen of it meanwhile, if it is a picture. */
  preview: string | null;
  state: 'waiting' | 'preparing' | 'sending' | 'failed';
  /** How much of it has been sent, 0 to 1, where that is known. */
  share?: number;
  /** Why it failed; `final` = it would fail again. */
  why?: string;
  final?: boolean;
}

/** What a question accepts. */
interface FileRule { accept: string[]; maxKb?: number }
type Job = { file: Blob; rule: FileRule; lost?: boolean } & Pick<Upload, 'key' | 'code' | 'name' | 'preview'>;

export type SendFile = (code: string, file: Blob, name: string, tell: (share: number) => void) => Promise<void>;

export interface Uploads {
  list: Upload[];
  add: (code: string, files: File[], rule: FileRule) => void;
  retry: (key: string) => void;
  drop: (key: string) => void;
}

/** A photo that was turned into another kind is called so too. */
const named = (name: string, type: string) => (type === 'image/jpeg' && !/\.jpe?g$/i.test(name) ? `${name.replace(/\.\w+$/, '')}.jpg` : name);

/** Why something could not be done with a file, in the user's words. */
export function failure(err: unknown): Pick<Upload, 'why' | 'final'> {
  if (err instanceof UnreadablePicture) return { why: RECORD.file.unreadable, final: true };
  if (err instanceof RangeError) return { why: err.message, final: true };
  const final = err instanceof ApiError && ['file-type', 'file-size'].includes(err.problem ?? '');
  return { why: err instanceof ApiError ? refusalOf(err).message : err instanceof Error ? err.message : WORDS.files.notSent, final };
}

/** Sends files one after the other: a phone has neither the memory nor the connection for several large photos at once. */
export function useUploads(send: SendFile): Uploads {
  const [list, setList] = useState<Upload[]>([]);
  const jobs = useRef(new Map<string, Job>());
  const count = useRef(0);
  const queue = useRef(Promise.resolve());
  const now = useRef(send);
  now.current = send;

  const drop = useCallback((key: string) => {
    const preview = jobs.current.get(key)?.preview;
    if (preview) URL.revokeObjectURL(preview);
    jobs.current.delete(key);
    setList((all) => all.filter((u) => u.key !== key));
  }, []);

  const run = useCallback((job: Job) => {
    const { key, code, name, file, rule } = job;
    const say = (is: Partial<Upload>) => setList((all) => all.map((u) => (u.key === key ? { ...u, ...is } : u)));
    job.lost = false;
    say({ state: 'waiting', share: undefined, why: undefined });
    queue.current = queue.current.then(async () => {
      if (!jobs.current.has(key)) return; // it was discarded while it waited
      try {
        say({ state: 'preparing' });
        const sent = await shrinkPicture(file, rule.accept);
        if (rule.maxKb && sent.size > rule.maxKb * 1024) throw new RangeError(WORDS.files.tooLarge(sizeSaid(rule.maxKb * 1024)));
        say({ state: 'sending' });
        await now.current(code, sent, named(name, sent.type), (share) => say({ share }));
        drop(key);
      } catch (err) {
        job.lost = err instanceof ApiError && err.kind === 'network';
        say({ state: 'failed', share: undefined, ...failure(err) });
      }
    });
  }, [drop]);

  const add = useCallback((code: string, files: File[], rule: FileRule) => {
    const added = files.map((file): Job => ({ key: String(count.current++), code, name: file.name, file, rule, preview: isPicture(file.type) ? URL.createObjectURL(file) : null }));
    for (const job of added) jobs.current.set(job.key, job);
    setList((all) => [...all, ...added.map(({ key, name, preview }): Upload => ({ key, code, name, preview, state: 'waiting' }))]);
    added.forEach(run);
  }, [run]);

  const retry = useCallback((key: string) => {
    const job = jobs.current.get(key);
    if (job) run(job);
  }, [run]);

  useEffect(() => {
    const kept = jobs.current;
    // what only failed because there was no connection goes on by itself
    const again = () => { for (const job of kept.values()) if (job.lost) run(job); };
    window.addEventListener('online', again);
    return () => {
      window.removeEventListener('online', again);
      for (const { preview } of kept.values()) if (preview) URL.revokeObjectURL(preview);
      kept.clear();
    };
  }, [run]);

  return useMemo(() => ({ list, add, retry, drop }), [list, add, retry, drop]);
}

/** A line of a signature, and how large the box was in which it was drawn: a turned phone has another one. */
export interface Stroke { width: number; height: number; points: [x: number, y: number][] }

export interface Around {
  uploads: Uploads;
  /** Question → the signature that has been drawn there and not been used yet. */
  drawings: Map<string, Stroke[]>;
  /** Question → what was said about it when the work was sent back; '' = that it has to be corrected. */
  remarks?: Record<string, string>;
}

export const AroundForm = createContext<Around | null>(null);

export function useAround(send: SendFile, remarks?: Around['remarks']): Around {
  const uploads = useUploads(send);
  const [drawings] = useState(() => new Map<string, Stroke[]>());
  return useMemo(() => ({ uploads, drawings, remarks }), [uploads, drawings, remarks]);
}
