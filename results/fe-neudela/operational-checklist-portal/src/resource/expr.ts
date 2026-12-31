import { formatDateTime, formatNumber, formatRelativeTime } from '../components/list-table/format';
import { TEXT } from '../text';
import { dayText, loggedText, summarize, typeName } from './summarize';

// Value expressions of a resource config: how a page reads a value out of a record.
// Pure data (no functions), so the generator writes configs as plain literals and this
// file is the only interpreter. `{n}` in a text is the 1-based item number, `{0}` an argument.

export type Expr =
  | { path: string; empty?: string }
  | { pick: string[]; empty?: string }
  | { count: string }
  | { join: string; pick: string[]; sep: string; empty?: string }
  | { dateTime: string; empty?: string }
  /** A day, `2026-01-31`. */
  | { day: string; empty?: string }
  | { relativeTime: string; empty?: string }
  /** What a log kept of a value: its days, points in time, yes and no in words. */
  | { logged: string }
  | { text: string }
  | { ifAny: string; then: string; else: string }
  | { plural: Expr; one: string; many: string }
  | { format: string; args: Expr[] }
  | { parts: { expr: Expr; format?: string }[]; sep: string }
  | { sumCount: string[] }
  | { yesNo: string; empty?: string }
  /** An amount: `1.250.000`. A number that is not one, such as a year, goes by `path`. */
  | { number: string; empty?: string }
  /** An object, a list or a free-form value in a few words (see summarize.ts). */
  | { summary: string; empty?: string }
  /** The name of a related record, or `text` when it has none of its own. */
  | { ref: string; text: string }
  | { oneOf: string; labels: Record<string, string>; empty?: string };

type Rec = Record<string, unknown>;

export function at(record: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((cur, key) => (cur && typeof cur === 'object' ? (cur as Rec)[key] : undefined), record);
}

const present = (v: unknown) => v !== undefined && v !== null && v !== '';

export function pick(record: unknown, paths: string[]): unknown {
  for (const p of paths) {
    const v = at(record, p);
    if (present(v)) return v;
  }
  return undefined;
}

export const countOf = (record: unknown, path: string) => {
  const v = at(record, path);
  return Array.isArray(v) ? v.length : 0;
};

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "{n}" → index + 1; "{0}".. → args. */
export function fill(text: string, index?: number, args: string[] = []): string {
  return text
    .replace(/\{n\}/g, index === undefined ? '{n}' : String(index + 1))
    .replace(/\{(\d+)\}/g, (_m, i) => args[Number(i)] ?? '');
}

/** The attributes of a record an expression reads; '' = the record as a whole. */
export function readBy(expr: Expr): string[] {
  const top = (path: string) => path.split('.')[0];
  return Object.entries(expr).flatMap(([key, value]): string[] => {
    if (key === 'plural') return readBy(value);
    if (key === 'args') return (value as Expr[]).flatMap(readBy);
    if (key === 'parts') return (value as { expr: Expr }[]).flatMap((p) => readBy(p.expr));
    if (key === 'pick') return 'join' in expr ? [] : (value as string[]).map(top);
    if (key === 'sumCount') return (value as string[]).map(top);
    return ['path', 'count', 'join', 'dateTime', 'day', 'relativeTime', 'logged', 'ifAny', 'yesNo', 'number', 'summary', 'ref', 'oneOf'].includes(key) ? [top(value)] : [];
  });
}

/** Evaluates an expression; `undefined` when the value is absent (callers decide the fallback). */
export function evaluate(expr: Expr, record: unknown, index?: number): unknown {
  if ('path' in expr) {
    const v = at(record, expr.path);
    return present(v) ? v : expr.empty;
  }
  if ('pick' in expr && !('join' in expr)) {
    const from = expr.pick.find((path) => present(at(record, path)));
    // a type is for software; people read its name in words
    if (from) return from.startsWith('@') ? typeName(String(at(record, from))) : at(record, from);
    return expr.empty === undefined ? undefined : fill(expr.empty, index);
  }
  if ('count' in expr) return countOf(record, expr.count);
  if ('sumCount' in expr) return expr.sumCount.reduce((n, p) => n + countOf(record, p), 0);
  if ('join' in expr) {
    const list = at(record, expr.join);
    const text = Array.isArray(list) ? list.map((x) => pick(x, expr.pick)).filter(present).join(expr.sep) : '';
    return text || expr.empty;
  }
  if ('dateTime' in expr) {
    const v = at(record, expr.dateTime) as string | undefined;
    return v ? formatDateTime(v) : expr.empty;
  }
  if ('day' in expr) {
    const v = at(record, expr.day);
    return present(v) ? dayText(String(v)) : expr.empty;
  }
  if ('ref' in expr) {
    const v = at(record, expr.ref) as { name?: string } | undefined;
    return v ? v.name || expr.text : undefined;
  }
  if ('relativeTime' in expr) {
    const v = formatRelativeTime(at(record, expr.relativeTime) as string | undefined);
    return v || expr.empty;
  }
  if ('logged' in expr) {
    const v = at(record, expr.logged);
    return present(v) ? loggedText(String(v)) : undefined;
  }
  if ('text' in expr) return fill(expr.text, index);
  if ('yesNo' in expr) {
    const v = at(record, expr.yesNo);
    return typeof v === 'boolean' ? (v ? TEXT.form.yes : TEXT.form.no) : expr.empty;
  }
  if ('number' in expr) {
    const v = at(record, expr.number);
    return present(v) ? formatNumber(Number(v)) : expr.empty;
  }
  if ('oneOf' in expr) {
    const v = at(record, expr.oneOf);
    return present(v) ? (expr.labels[String(v)] ?? String(v)) : expr.empty;
  }
  if ('summary' in expr) return summarize(at(record, expr.summary)) || expr.empty;
  if ('ifAny' in expr) return countOf(record, expr.ifAny) > 0 ? expr.then : expr.else;
  if ('plural' in expr) return plural(Number(evaluate(expr.plural, record, index) ?? 0), expr.one, expr.many);
  if ('format' in expr) return fill(expr.format, index, expr.args.map((a) => String(evaluate(a, record, index) ?? '')));
  if ('parts' in expr) {
    return expr.parts
      .map((p) => {
        const v = evaluate(p.expr, record, index);
        return present(v) ? (p.format ? fill(p.format, index, [String(v)]) : String(v)) : undefined;
      })
      .filter(present)
      .join(expr.sep);
  }
  return undefined;
}

export const text = (expr: Expr, record: unknown, index?: number): string | undefined => {
  const v = evaluate(expr, record, index);
  return present(v) ? String(v) : undefined;
};
