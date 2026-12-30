import { useContext } from 'react';
import { Link } from 'react-router';
import { LinksContext } from '../../resource/place';
import { RESOURCES } from '../components';
import type { Ref, Shows } from './types';
import { valueText } from './words';

// A value of a process or a task as somebody reads it: a record is a link where its page may be opened, a list is
// one line per row, and a personal value is only named.

/** A record, as a link where whoever reads it may open it. */
export function RecordName({ value, fallback }: Readonly<{ value: Ref | null | undefined; fallback?: string }>) {
  const links = useContext(LinksContext);
  if (!value) return fallback ? <>{fallback}</> : null;
  const page = value.resource && RESOURCES[value.resource]?.page;
  const name = value.name ?? fallback ?? '';
  return links && page && value.id && links.mayOpen(page) ? <Link className="lab-relation" to={links.recordOf(page, value.id)}>{name}</Link> : <>{name}</>;
}

export function ShownValue({ shown }: Readonly<{ shown: Shows }>) {
  if (shown.personal && shown.value === undefined) return <span className="pr-muted">—</span>;
  if (shown.type === 'reference' || shown.type === 'record') return <RecordName value={shown.value} />;
  if (shown.type === 'list') {
    const rows = (shown.value ?? []) as Shows[][];
    return (
      <ul className="pr-rows">
        {rows.map((row, i) => (
          <li key={i}>
            {row.map((cell, j) => <span key={j} className={j === 0 ? 'pr-rows__main' : 'pr-rows__more'}><ShownValue shown={cell} /></span>)}
          </li>
        ))}
        {shown.more ? <li className="pr-muted">+{shown.more}</li> : null}
      </ul>
    );
  }
  return <>{valueText(shown)}</>;
}

/** What a step was given, did, or what a task shows: a title and a value, one under the other. */
export function Facts({ shows, label }: Readonly<{ shows: Shows[]; label?: string }>) {
  if (!shows.length) return null;
  return (
    <dl className="pr-facts" aria-label={label}>
      {shows.map((s, i) => (
        <div key={`${s.title}-${i}`} className="pr-facts__row">
          <dt>{s.title}</dt>
          <dd><ShownValue shown={s} /></dd>
        </div>
      ))}
    </dl>
  );
}
