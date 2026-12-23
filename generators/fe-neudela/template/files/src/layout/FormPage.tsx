import { useEffect, useRef, useState } from 'react';
import type { FormEventHandler, ReactNode } from 'react';
import { NeuronAlert, NeuronBreadcrumb, NeuronButton, NeuronModal } from 'neudela';
import '../components/form/Form.css';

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
  submitAttempt: number;
  steps?: Steps;
  children: ReactNode;
}>) {
  const [confirming, setConfirming] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (submitAttempt > 0 && errorCount > 0) summaryRef.current?.focus();
    // only on a new attempt, not while the user fixes fields
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitAttempt]);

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
        {errorCount > 0 && (
          <div ref={summaryRef} tabIndex={-1} className="fm-summary" role="alert">
            <NeuronAlert
              variant="danger"
              title={`${errorCount} ${errorCount === 1 ? 'field needs' : 'fields need'} attention`}
              description="Fields with errors are outlined in red."
            />
          </div>
        )}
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
