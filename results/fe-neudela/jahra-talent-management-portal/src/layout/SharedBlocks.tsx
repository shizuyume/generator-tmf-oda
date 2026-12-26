import { DetailCard } from '../components/detail/DetailCard';
import { Custom } from './custom';
import type { CustomBlock, TextBlock } from './types';

// The blocks a record page and the Overview have in common.

/** Plain text; an empty line starts a new paragraph. */
export function TextCard({ block: { title, text } }: Readonly<{ block: TextBlock }>) {
  const paragraphs = text.trim().split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>);
  return title
    ? <DetailCard title={title}><div className="fl-text">{paragraphs}</div></DetailCard>
    : <div className="dt-card"><div className="dt-card__body fl-text">{paragraphs}</div></div>;
}

/** With a title it sits in a card; without one it looks as it likes. */
export function CustomCard({ block: { component, title, props }, record }: Readonly<{ block: CustomBlock; record?: Record<string, any> }>) {
  const own = <Custom name={component} {...props} {...(record ? { record } : {})} />;
  return title ? <DetailCard title={title}>{own}</DetailCard> : own;
}
