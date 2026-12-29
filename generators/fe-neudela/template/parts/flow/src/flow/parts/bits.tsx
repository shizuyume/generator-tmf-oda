import { useId } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { CheckCheck, CircleAlert, Info, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { iconNamed } from '../icons';
import { iconOf } from '../say';
import type { Ctx } from '../say';
import type { Step } from '../types';

// Small things the screens of a flow are made of.

/** A button that is only a sign: what it does is said to whoever does not see it, and to whoever waits over it. */
export function Tool({ icon: Icon, label, keys, off, size = 18, className = '', ...button }: Readonly<Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & { icon: LucideIcon; label: string; /** Said with it: `Ctrl+Z`. */ keys?: string; off?: boolean; size?: number }>) {
  return (
    <button type="button" className={`fw-tool ${className}`} aria-label={label} title={keys ? `${label} (${keys})` : label} aria-disabled={off || undefined} {...button} onClick={off ? undefined : button.onClick}>
      <Icon size={size} aria-hidden="true" />
    </button>
  );
}

/** The sign of a step: its shape says what kind it is, its icon what it does. */
export function Tile({ ctx, step, size = 18 }: Readonly<{ ctx: Ctx; step: Step; size?: number }>) {
  return <TileOf type={step.type} icon={iconOf(ctx, step)} size={size} />;
}
export function TileOf({ type, icon, size = 18 }: Readonly<{ type: string; icon: string; size?: number }>) {
  const Icon = iconNamed(icon);
  return <span className="fw-tile" data-kind={type} aria-hidden="true"><Icon size={size} /></span>;
}

const BOX = { info: Info, good: CheckCheck, warn: TriangleAlert, bad: CircleAlert, plain: Info };
/** A few words that matter here. */
export function Box({ tone = 'plain', icon, children }: Readonly<{ tone?: keyof typeof BOX; icon?: LucideIcon; children: ReactNode }>) {
  const Icon = icon ?? BOX[tone];
  return <div className={`fw-box fw-box--${tone}`} role={tone === 'bad' ? 'alert' : undefined}><Icon size={16} aria-hidden="true" /><div>{children}</div></div>;
}

/** A part of a panel, with its heading. */
export function Section({ title, more, children }: Readonly<{ title: ReactNode; more?: ReactNode; children: ReactNode }>) {
  const id = useId();
  return <section className="fw-part" aria-labelledby={id}><h3 id={id}>{title}{more && <small>{more}</small>}</h3>{children}</section>;
}
