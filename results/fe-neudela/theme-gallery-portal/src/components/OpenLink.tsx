import { useContext } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router';
import { LinksContext } from '../resource/place';
import type { RecordPage } from '../resource/types';

/**
 * What opens a record. With an address it is a link, so it can be opened in a new tab or copied; inside
 * another app it is a button that looks the same.
 */
export function OpenLink({ href, onOpen, className, label, children }: Readonly<{ href?: string; onOpen: () => void; className?: string; label?: string; children: ReactNode }>) {
  const open = (e: MouseEvent) => {
    e.stopPropagation(); // the row around it opens the record too
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // the browser knows what to do
    e.preventDefault();
    onOpen();
  };
  const shared = { className: `lab-open ${className ?? ''}`.trim(), 'aria-label': label, onClick: open };
  return href ? <a href={href} {...shared}>{children}</a> : <button type="button" {...shared}>{children}</button>;
}

/** TMF names what is there: `CategoryRef` (or `@referredType`) is a reference, `Category` the thing itself. */
const isReference = (record: any) => !!record['@referredType'] || /(^|Ref)$/.test(record['@type'] ?? '');

/** The name of a related record leads to its page; plain text where there is no such page, or not for this user. */
export function RecordLink({ to: { page, orValue } = {}, record, children }: Readonly<{ to?: Partial<RecordPage>; record: any; children: ReactNode }>) {
  const links = useContext(LinksContext);
  return links && page && record?.id && (!orValue || isReference(record)) && links.mayOpen(page)
    ? <Link className="lab-relation" to={links.recordOf(page, String(record.id))}>{children}</Link>
    : children;
}
