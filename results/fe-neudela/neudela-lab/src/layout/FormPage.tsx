import { useEffect, useRef, useState } from 'react';
import type { FormEventHandler, ReactNode } from 'react';
import { NeuronBreadcrumb, NeuronButton, NeuronModal } from 'neudela';
import { ErrorSummary } from '../components/form/FormDialog';

interface Steps {
  index: number;
  count: number;
  onBack: () => void;
  onNext: () => void;
}

// The create / edit form as a page (layout `form.mode: page`): the counterpart of FormDialog,
// with its actions in a bar that stays at the bottom of the window.
export function FormPage({
  breadcrumbRoot,
  title,
  description,
  formId,
  submitLabel,
  submitting,
  dirty,
  onSubmit,
  onClose,
  errorCount,
  notes,
  submitAttempt,
  steps,
  children,
}: Readonly<{
  breadcrumbRoot: string;
  title: string;
  description?: string;
  formId: string;
  submitLabel: string;
  submitting: boolean;
  /** Something was changed: Cancel asks before dropping it. */
  dirty: boolean;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onClose: () => void;
  errorCount: number;
  notes?: string[];
  submitAttempt: number;
  steps?: Steps;
  children: ReactNode;
}>) {
  const [confirming, setConfirming] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  const cancel = () => (dirty ? setConfirming(true) : onClose());
  const last = !steps || steps.index === steps.count - 1;

  return (
    <div className="lab-page fl-page">
      <header>
        <NeuronBreadcrumb items={[{ label: breadcrumbRoot, onClick: cancel }, { label: title }]} />
        <h1 ref={titleRef} tabIndex={-1} className="lab-page__title fl-page__title">{title}</h1>
        {description && <p className="lab-page__subtitle">{description}</p>}
      </header>

      <form
        id={formId}
        className="fm-form"
        noValidate
        onSubmit={(e) => {
          // Enter in a step before the last one moves on instead of saving
          if (last) return onSubmit(e);
          e.preventDefault();
          return steps!.onNext();
        }}
      >
        <ErrorSummary errorCount={errorCount} notes={notes} submitAttempt={submitAttempt} />
        {children}
      </form>

      <div className="fl-bar">
        <NeuronButton type="button" variant="secondary" onClick={cancel} disabled={submitting}>Cancel</NeuronButton>
        <span className="fl-bar__space" />
        {steps && steps.index > 0 && (
          <NeuronButton type="button" variant="secondary" onClick={steps.onBack} disabled={submitting}>Back</NeuronButton>
        )}
        {last
          ? <NeuronButton key="save" type="submit" form={formId} variant="primary" loading={submitting}>{submitLabel}</NeuronButton>
          : <NeuronButton key="next" type="button" variant="primary" onClick={steps!.onNext}>Next</NeuronButton>}
      </div>

      <NeuronModal
        open={confirming}
        onClose={() => setConfirming(false)}
        size="md"
        title="Discard your changes?"
        description="What you entered in this form has not been saved."
        footer={
          <div className="lab-modal-actions">
            <NeuronButton variant="secondary" onClick={() => setConfirming(false)}>Keep editing</NeuronButton>
            <NeuronButton variant="danger" onClick={onClose}>Discard changes</NeuronButton>
          </div>
        }
      />
    </div>
  );
}
