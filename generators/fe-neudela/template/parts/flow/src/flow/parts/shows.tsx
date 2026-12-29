import { shown } from '../say';
import type { Because, Field, Shows } from '../types';
import { WORDS, low } from '../text';

// Values as the service sends them to be read: `{ title, type, value }`.

const valueOf = (s: Shows, field?: Field): string => {
  if (s.personal) return '•••';
  if (s.type === 'list') return Array.isArray(s.value) ? WORDS.lines(s.value.length + (s.more ?? 0)) : '—';
  return shown(s.value, field ?? { type: s.type });
};

export function ShownRows({ rows, fields = {} }: Readonly<{ rows: Shows[]; fields?: Record<string, Field> }>) {
  return (
    <dl className="fw-kv">
      {rows.map((s, i) => {
        const field = fields[s.title];
        // a list: each line on one of its own
        const lines = s.type === 'list' && Array.isArray(s.value) ? s.value.slice(0, 6).map((row: any) => (Array.isArray(row) ? row.map((c: Shows) => valueOf(c)) : Object.entries(field?.of ?? {}).filter(([k]) => row?.[k] !== undefined).map(([k, f]) => shown(row[k], f))).filter(Boolean).join(', ')) : null;
        return <div key={i} style={{ display: 'contents' }}><dt>{s.title}</dt><dd>{lines ? <>{lines.map((l: string, k: number) => <div key={k}>{l}</div>)}{(s.more ?? 0) + Math.max(0, s.value.length - 6) > 0 && <div>+ {WORDS.lines((s.more ?? 0) + Math.max(0, s.value.length - 6))}</div>}</> : valueOf(s, field)}</dd></div>;
      })}
    </dl>
  );
}

/** `Nilai pesanan Rp 12.500.000: paling sedikit Rp 10.000.000`. */
export function becauseWords(b: Because): string {
  const sign = b.is === 'filled' ? (b.than === false ? WORDS.sign.empty : WORDS.sign.filled) : WORDS.sign[b.is as 'is'];
  const than = b.is === 'filled' ? '' : ` ${Array.isArray(b.than) ? WORDS.list(b.than.map((x) => shown(x))) : typeof b.than === 'number' && b.type === 'money' ? shown({ value: b.than, unit: b.value?.unit ?? '' }) : shown(b.than)}`;
  return `${b.title}: ${b.value === undefined || b.value === null ? '—' : shown(b.value, { type: b.type })} (${low(sign)}${than})`;
}
