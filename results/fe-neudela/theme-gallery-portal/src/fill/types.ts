import type { Answers, Definition } from './engine';

// What the service says about work to fill in (generators/be-go/docs/app-contract.md, 7).

export interface FillPerson { id: string; name: string }

/** A photo, another file, or a signature. */
export interface FillFile {
  id: string;
  name: string;
  type: string;
  size: number;
  url: string;
  at?: string;
  by?: string;
}

export type FillStep = 'start' | 'fill' | 'submit' | 'approve' | 'revise';

export interface FillDocument {
  record: {
    id: string;
    name: string;
    /** What the work is called: the name of its form. */
    title: string;
    status: string;
    place: string[];
    opensAt: string | null;
    dueAt: string | null;
    closesAt: string | null;
    late: boolean;
    who: FillPerson | null;
  };
  form: Definition & { instruction: string; drafts: boolean; review: boolean };
  /** null: nobody has started. */
  round: {
    number: number;
    startedAt: string | null;
    savedAt: string | null;
    submittedAt: string | null;
    note: string | null;
    by: FillPerson | null;
    /** The ETag to save with. */
    revision: string;
  } | null;
  /** Empty for everybody but the person who fills it in, until the round is sent. */
  answers: Answers;
  files: Record<string, FillFile[]>;
  notApplicable: string[];
  progress: { done: number; total: number };
  /** The last decision. */
  decision: { round: number; what: 'approve' | 'revise'; note: string | null; fields: { code: string; note?: string }[]; by: string; at: string } | null;
  rounds: { number: number; submittedAt: string | null; decision: 'approve' | 'revise' | null }[];
  may: FillStep[];
  /** Why the person who should cannot go on. */
  why: 'not-yet' | 'closed' | 'status' | null;
}

/** Somebody has started: there is a round with answers. */
export type StartedDocument = FillDocument & { round: NonNullable<FillDocument['round']> };
