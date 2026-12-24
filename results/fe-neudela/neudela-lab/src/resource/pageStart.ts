import { createContext } from 'react';
import type { Scalar } from '../layout/types';

/**
 * What a page opens with, when something in the app leads there: a record, an empty form, or only the
 * records with certain values. The shell provides it (App.tsx); a page in another app has none.
 */
export interface PageStart {
  openId?: string;
  create?: boolean;
  /** `label` and `text` = what the attribute and its values are called, for the filter chip. */
  where?: { attribute: string; label: string; values: Scalar[]; text: string }[];
  /** The user has moved on from this: a refresh does not come back to it. */
  moveOn?: () => void;
}

export const NO_START: PageStart = {};
export const PageStartContext = createContext(NO_START);
