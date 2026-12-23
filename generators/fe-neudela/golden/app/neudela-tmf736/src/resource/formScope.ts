import { createContext } from 'react';
import type { Twin } from './twins';
import type { Values } from './values';

/** What a field needs to know about the form around it, however deep in a list it is. */
export interface FormScopeValue {
  /** The values the form was opened with to edit a record; null when creating. */
  opened: Values | null;
  /** What one record is called, e.g. "product offering". */
  noun: string;
  /** Another record with this value in the attribute the field writes; null when there is none, or the service cannot say. */
  twinOf: (field: string, value: string, signal: AbortSignal) => Promise<Twin | null>;
  /** Checks a field again: something it is compared with has changed. */
  recheck: (name: string) => void;
  /** What was wrong at this path no longer is. */
  settled: (name: string) => void;
}

export const FormScope = createContext<FormScopeValue>({
  opened: null,
  noun: 'record',
  twinOf: async () => null,
  recheck: () => {},
  settled: () => {},
});
