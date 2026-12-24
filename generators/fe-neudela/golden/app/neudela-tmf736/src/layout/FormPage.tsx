import type { FormEventHandler, ReactNode } from 'react';
import { NeuronBreadcrumb, NeuronButton } from 'neudela';
import PageTitle from '../components/PageTitle';
import { ErrorSummary } from '../components/form/FormDialog';
import { TEXT } from '../text';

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
  rootHref,
  title,
  description,
  formId,
  submitLabel,
  submitting,
  onSubmit,
  onClose,
  errorCount,
  notes,
  submitAttempt,
  steps,
  children,
}: Readonly<{
  breadcrumbRoot: string;
  /** The address of what the form leads back to. */
  rootHref?: string;
  title: string;
  description?: string;
  formId: string;
  submitLabel: string;
  submitting: boolean;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onClose: () => void;
  errorCount: number;
  notes?: string[];
  submitAttempt: number;
  steps?: Steps;
  children: ReactNode;
}>) {
  const last = !steps || steps.index === steps.count - 1;

  return (
    <div className="lab-page fl-page">
      <header>
        <NeuronBreadcrumb items={[{ label: breadcrumbRoot, href: rootHref, onClick: onClose }, { label: title }]} />
        <PageTitle className="lab-page__title">{title}</PageTitle>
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
        <ErrorSummary errorCount={errorCount} notes={notes} submitAttempt={submitAttempt} toField />
        {children}
      </form>

      <div className="fl-bar">
        <NeuronButton type="button" variant="secondary" onClick={onClose} disabled={submitting}>{TEXT.form.cancel}</NeuronButton>
        <span className="fl-bar__space" />
        {steps && steps.index > 0 && (
          <NeuronButton type="button" variant="secondary" onClick={steps.onBack} disabled={submitting}>{TEXT.form.back}</NeuronButton>
        )}
        {last
          ? <NeuronButton key="save" type="submit" form={formId} variant="primary" loading={submitting}>{submitLabel}</NeuronButton>
          : <NeuronButton key="next" type="button" variant="primary" onClick={steps!.onNext}>{TEXT.form.next}</NeuronButton>}
      </div>
    </div>
  );
}

/** While the record to edit is being read. */
export function FormSkeleton({ label }: Readonly<{ label?: string }>) {
  return (
    <div className="lab-page fl-page" aria-busy="true">
      <span className="dt-sr-only" role="status">{label}</span>
      <div className="dt-header">
        <div className="dt-skel dt-skel--crumb" />
        <div className="dt-skel dt-skel--title" />
        <div className="dt-skel dt-skel--text" />
      </div>
      <div className="dt-skel dt-skel--card" />
    </div>
  );
}
