import { apiGet, apiSend } from '../service/api';

/** What a role may do with a feature of the app. */
export interface MatrixRow {
  feature: string;
  name: string;
  group?: string;
  /** By column; only those the feature offers. */
  rights: Record<string, boolean>;
  offered: string[];
  /** Steps that are allowed one by one. */
  buttons: { action: string; label: string; allowed: boolean }[];
}

export interface Matrix {
  role: { id: string; name: string };
  /** How many people have the role. */
  users: number;
  /** The caller is one of them, and cannot change it. */
  own: boolean;
  rows: MatrixRow[];
}

const at = (roles: string, id: string) => `${roles}/${encodeURIComponent(id)}/matrix`;
export const readMatrix = (roles: string, id: string, signal?: AbortSignal) => apiGet<Matrix>(at(roles, id), undefined, signal);

/** Only what differs is sent: what somebody else changes at the same time stays. */
export const saveMatrix = (roles: string, id: string, before: Matrix, after: MatrixRow[]) => apiSend<Matrix>('PUT', at(roles, id), {
  rows: after.flatMap((row, i) => {
    const was = before.rows[i];
    const rights = Object.fromEntries(row.offered.filter((c) => row.rights[c] !== was.rights[c]).map((c) => [c, !!row.rights[c]]));
    const buttons = row.buttons.some((b, j) => b.allowed !== was.buttons[j].allowed) && row.buttons.filter((b) => b.allowed).map((b) => b.action);
    return Object.keys(rights).length || buttons ? [{ feature: row.feature, ...(Object.keys(rights).length ? { rights } : {}), ...(buttons ? { buttons } : {}) }] : [];
  }),
});

export const changesIn = (before: Matrix, after: MatrixRow[]) => after.reduce((n, row, i) => n
  + row.offered.filter((c) => row.rights[c] !== before.rows[i].rights[c]).length
  + row.buttons.filter((b, j) => b.allowed !== before.rows[i].buttons[j].allowed).length, 0);

/** The columns that mean something for at least one feature, viewing first. */
export function columnsOf(rows: MatrixRow[]): string[] {
  const known = ['read', 'create', 'update', 'delete', 'approve', 'export'];
  const all = [...new Set(rows.flatMap((r) => r.offered))];
  return [...known.filter((c) => all.includes(c)), ...all.filter((c) => !known.includes(c))];
}

/** A row in which these columns or buttons are switched: whoever may do something may also look, and without looking there is nothing to do. */
export function switched(row: MatrixRow, on: boolean, what: { rights?: string[]; buttons?: string[] }): MatrixRow {
  const rights = { ...row.rights };
  for (const c of what.rights ?? []) if (row.offered.includes(c)) rights[c] = on;
  let buttons = row.buttons.map((b) => (what.buttons?.includes(b.action) ? { ...b, allowed: on } : b));
  if (row.offered.includes('read')) {
    if (on) rights.read = true;
    else if (what.rights?.includes('read')) {
      for (const c of row.offered) rights[c] = false;
      buttons = buttons.map((b) => ({ ...b, allowed: false }));
    }
  }
  return { ...row, rights, buttons };
}

/** Whether all of these are allowed, or some. */
export function stateOf(values: boolean[]): { checked: boolean; indeterminate: boolean } {
  const n = values.filter(Boolean).length;
  return { checked: n > 0 && n === values.length, indeterminate: n > 0 && n < values.length };
}
