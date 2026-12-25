import { createContext, useContext, useEffect, useRef } from 'react';
import type { FormEventHandler, MouseEvent, ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { NeuronAlert, NeuronButton } from 'neudela';
import { TEXT } from '../../text';
import Dialog from '../Dialog';
import { CONTROL, focusProblem } from './focusProblem';
import { useGrowing } from './useGrowing';
import './Form.css';

// Create / edit form in a dialog, after the Neudela Logistics Dashboard "Create shipment"
// form: title + description, a scrolling body, and a footer with Cancel + the primary action
// sharing the width. No ✕ in the corner — Cancel (or Escape) closes it.

/** 520, 760 and 1040 px: one, two and three columns of fields. */
export type DialogSize = 'sm' | 'md' | 'lg';

interface FormDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  formId: string;
  submitLabel: string;
  submitting: boolean;
  onSubmit: FormEventHandler<HTMLFormElement>;
  /** Fields currently in error after a submit attempt; > 0 shows the summary. */
  errorCount: number;
  /** What the service refused that no field on screen is about. */
  notes?: string[];
  /** Bumps on every failed submit so the summary takes focus again. */
  submitAttempt: number;
  /** How large it is at least: it grows with what is in it, and on a phone it fills the screen. */
  size?: DialogSize;
  /** Without a size, the dialog of the template: 'wide' (760px) for forms with repeatable groups; 'narrow' (520px) for a few fields. */
  width?: 'wide' | 'narrow';
  children: ReactNode;
}

/**
 * What keeps the form from being saved; screen readers hear it. After a failed submit it takes the focus,
 * or (`toField`, where the form is long) the first field with a problem does.
 */
export function ErrorSummary({ errorCount, notes = [], submitAttempt, toField = false }: Readonly<{ errorCount: number; notes?: string[]; submitAttempt: number; toField?: boolean }>) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = errorCount > 0 || notes.length > 0;

  useEffect(() => {
    if (submitAttempt > 0 && visible && !(toField && focusProblem(ref.current!.closest('form')!))) ref.current!.focus();
    // only on a new attempt, not while the user fixes fields
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitAttempt]);

  if (!visible) return null;
  return (
    <div ref={ref} tabIndex={-1} className="fm-summary" role="alert">
      <NeuronAlert
        variant="danger"
        title={errorCount > 0 ? TEXT.form.needAttention(errorCount) : TEXT.form.notAccepted}
        description={(
          <>
            {errorCount > 0 && TEXT.form.fixFields}
            {errorCount > 0 && notes.length > 0 && <br />}
            {errorCount > 0 && notes.length > 0 && TEXT.form.notAccepted}
            {notes.length > 0 && <ul className="fm-summary__notes">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          </>
        )}
      />
    </div>
  );
}

export function FormDialog({
  open,
  onClose,
  title,
  description,
  formId,
  submitLabel,
  submitting,
  onSubmit,
  errorCount,
  notes,
  submitAttempt,
  size,
  width = 'wide',
  children,
}: Readonly<FormDialogProps>) {
  const form = useRef<HTMLFormElement>(null);
  useGrowing(form, open && !!size);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      className={size ? `fm-dialog fm-dialog--fit fm-dialog--${size}` : `fm-dialog fm-dialog--${width}`}
      title={title}
      description={description}
      showCloseButton={false}
      closeOnBackdrop={false}
      footer={
        <div className="fm-actions">
          <NeuronButton type="button" variant="secondary" onClick={onClose} disabled={submitting}>{TEXT.form.cancel}</NeuronButton>
          <NeuronButton type="submit" form={formId} variant="primary" loading={submitting}>{submitLabel}</NeuronButton>
        </div>
      }
    >
      <form ref={form} id={formId} className="fm-form" noValidate onSubmit={onSubmit}>
        <ErrorSummary errorCount={errorCount} notes={notes} submitAttempt={submitAttempt} />
        {children}
      </form>
    </Dialog>
  );
}

/** What the heading of a FormSection is, below the headings around it. */
export const HeadingLevel = createContext<'h2' | 'h3'>('h3');

/** A labelled block of the form; `hint` sits on the right of the label line, `note` under it. */
export function FormSection({
  title,
  required,
  hint,
  note,
  children,
}: Readonly<{ title: string; required?: boolean; hint?: ReactNode; note?: string; children: ReactNode }>) {
  const Heading = useContext(HeadingLevel);
  return (
    <section className="fm-section">
      <div className="fm-section__head">
        <Heading className="fm-section__title">
          {title}
          {required && <span className="fm-required" aria-hidden="true"> *</span>}
        </Heading>
        {hint && <span className="fm-hint">{hint}</span>}
      </div>
      {note && <p className="fm-note">{note}</p>}
      {children}
    </section>
  );
}

export function FormGrid({ columns = 2, children }: Readonly<{ columns?: 2 | 3; children: ReactNode }>) {
  return <div className={`fm-grid fm-grid--${columns}`}>{children}</div>;
}

/** One entry of a repeatable group: number badge, title, remove button, fields. */
export function RepeatableItem({
  index,
  title,
  removeLabel,
  canRemove = true,
  problem,
  onRemove,
  children,
}: Readonly<{
  index: number;
  title: string;
  removeLabel: string;
  canRemove?: boolean;
  /** What is wrong with the entry as a whole, e.g. that it is there twice. */
  problem?: string;
  onRemove: () => void;
  children: ReactNode;
}>) {
  const remove = (e: MouseEvent<HTMLElement>) => {
    const item = e.currentTarget.closest('.fm-item')!;
    const list = item.parentElement!;
    const [next, before] = [item.nextElementSibling, item.previousElementSibling].map((x) => x?.querySelector<HTMLElement>(':scope > .fm-item__head > .fm-item__remove'));
    onRemove();
    // the button is gone with its entry: on to the entry beside it, or to adding one
    requestAnimationFrame(() => (next ?? before ?? list.querySelector<HTMLElement>(':scope > .fm-add'))?.focus());
  };
  return (
    <div className={problem ? 'fm-item fm-item--problem' : 'fm-item'} role="group" aria-label={title}>
      <div className="fm-item__head">
        <span className="fm-item__badge" aria-hidden="true">{index + 1}</span>
        <span className="fm-item__title">{title}</span>
        <NeuronButton
          type="button"
          variant="text"
          size="sm"
          iconOnly
          aria-label={removeLabel}
          title={canRemove ? TEXT.form.remove : TEXT.form.oneRequired}
          className="fm-item__remove"
          disabled={!canRemove}
          onClick={remove}
        >
          <Trash2 size={16} />
        </NeuronButton>
      </div>
      {problem && <p className="fm-error fm-item__problem">{problem}</p>}
      <div className="fm-item__body">{children}</div>
    </div>
  );
}

/** Full-width dashed "+ Add …" button under a repeatable group; the cursor goes on to the new entry. */
export function AddItemButton({ label, onClick }: Readonly<{ label: string; onClick: () => void }>) {
  const add = ({ currentTarget: { parentElement: list } }: MouseEvent<HTMLElement>) => {
    onClick();
    requestAnimationFrame(() => [...list!.querySelectorAll(':scope > .fm-item > .fm-item__body')].at(-1)?.querySelector<HTMLElement>(CONTROL)?.focus());
  };
  return (
    <button type="button" className="fm-add" onClick={add}>
      <Plus size={16} aria-hidden="true" />
      {label}
    </button>
  );
}

/** "Optional" marker for a field label's right side (NeuronTextArea labelAction). */
export function OptionalMark() {
  return <span className="fm-hint">{TEXT.form.optional}</span>;
}

/** Number of leaf errors in a react-hook-form errors object. */
export function countErrors(errors: unknown): number {
  if (!errors || typeof errors !== 'object') return 0;
  const e = errors as Record<string, unknown>;
  if (typeof e.message === 'string' && 'type' in e) return 1;
  return Object.values(e).reduce<number>((n, v) => n + countErrors(v), 0);
}
