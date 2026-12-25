import { useState } from 'react';
import { NeuronButton } from 'neudela';
import CopyButton from '../components/detail/CopyButton';
import Dialog from '../components/Dialog';
import { ErrorSummary, countErrors } from '../components/form/FormDialog';
import { formatDateTime } from '../components/list-table/format';
import LeaveQuestion from './LeaveQuestion';
import { FormField } from './fields';
import { FormScope } from './formScope';
import { usePlace } from './place';
import type { Question } from './place';
import { icon } from './render';
import { WORDS } from './text';
import type { ActionConfig, FieldConfig, ResourceConfig } from './types';
import { withGiven } from './useChoice';
import { useLookups } from './useLookups';
import { useRecordForm } from './useRecordForm';
import { useUnsaved } from './useUnsaved';
import { lookupsIn } from './values';
import './Resource.css';

// What is asked before a step is taken: the attributes it needs and the reason, in a form like any other, or
// only whether the user is sure.

const reasonField = ({ label, required, maxLength }: NonNullable<ActionConfig['reason']>): FieldConfig => ({
  kind: 'textarea', name: 'reason', label, placeholder: label, autoResize: true, minRows: 2, maxRows: 6, maxLength,
  ...(required ? { required: { message: WORDS.reasonNeeded } } : {}),
});

type Send = (body: object, key?: string) => Promise<unknown>;

/** The step as the form of a record that is created: the form engine sends it once, and puts refusals next to their fields. */
function asForm(config: ResourceConfig, { name, label, form, reason, toast }: ActionConfig, record: Record<string, any>, send: Send): ResourceConfig {
  return {
    service: { ...config.service, create: send },
    lookups: config.lookups,
    list: config.list,
    form: {
      formId: `step-${name}-form`,
      width: 'narrow',
      title: label,
      description: '',
      submitLabel: label,
      validateOn: 'submit',
      fields: [...withGiven(form?.fields ?? [], (other) => record[other]?.id, name), ...(reason ? [reasonField(reason)] : [])],
      guard: [],
      payload: { ...form?.payload, ...(reason ? { reason: { from: 'reason', omitEmpty: true } } : {}) },
      toast,
    },
  };
}

function Footer({ action, busy, onClose, form, onConfirm }: Readonly<{ action: ActionConfig; busy: boolean; onClose: () => void; form?: string; onConfirm?: () => void }>) {
  return (
    <div className="lab-modal-actions">
      <NeuronButton type="button" variant="secondary" onClick={onClose} disabled={busy}>{WORDS.back}</NeuronButton>
      <NeuronButton type={form ? 'submit' : 'button'} form={form} variant={action.tone === 'danger' ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}>{action.label}</NeuronButton>
    </div>
  );
}

const about = (name: string, { confirm }: ActionConfig) => <><strong>{name}</strong>{confirm && <>. {confirm}</>}</>;

interface QuestionProps {
  action: ActionConfig;
  /** What the record is called. */
  name: string;
  onClose: () => void;
}

export function StepForm({ config, action, name, record, send, onClose, onError }: Readonly<QuestionProps & { config: ResourceConfig; record: Record<string, any>; send: Send; onError: (message: string) => void }>) {
  const [asked] = useState(() => asForm(config, action, record, send)); // one form per question
  const { form, fields, control, errors, isDirty, attempt, saving, notes, submit, scope } = useRecordForm({
    config: asked,
    open: true,
    shown: (field) => asked.form!.fields.some((f) => f.name === field),
    onInvalid: () => {},
    onSaved: async () => onClose(),
    onError,
  });
  const lookups = { state: useLookups(config.lookups, lookupsIn(fields), true), fns: config.lookups };

  // like any form: what was typed is not lost without a question, whichever way it is left
  useUnsaved(isDirty);
  const { unsaved } = usePlace();
  const [question, setQuestion] = useState<Question | null>(null);
  const close = () => {
    if (saving) return;
    if (unsaved.current) setQuestion({ stay: () => setQuestion(null), leave: () => { unsaved.current = false; onClose(); } });
    else onClose();
  };

  return (
    <FormScope.Provider value={scope}>
      <Dialog
        open
        onClose={close}
        size="lg"
        className="fm-dialog fm-dialog--narrow"
        title={action.label}
        description={about(name, action)}
        showCloseButton={false}
        closeOnBackdrop={false}
        footer={<Footer action={action} busy={saving} onClose={close} form={form.formId} />}
      >
        <form id={form.formId} className="fm-form" noValidate onSubmit={submit}>
          <ErrorSummary errorCount={attempt > 0 ? countErrors(errors) : 0} notes={notes} submitAttempt={attempt} />
          {fields.map((f) => <FormField key={f.name} control={control} field={f} lookups={lookups} />)}
        </form>
      </Dialog>
      <LeaveQuestion question={question} />
    </FormScope.Provider>
  );
}

export function StepQuestion({ action, name, busy, onConfirm, onClose }: Readonly<QuestionProps & { busy: boolean; onConfirm: () => void }>) {
  return (
    <Dialog
      open
      onClose={() => { if (!busy) onClose(); }}
      size="md"
      variant={action.tone === 'danger' ? 'danger' : undefined}
      icon={action.tone === 'danger' && action.icon ? icon({ ...action.icon, size: 20 }) : undefined}
      title={action.label}
      description={about(name, action)}
      footer={<Footer action={action} busy={busy} onClose={onClose} onConfirm={onConfirm} />}
    />
  );
}

/** A new password for somebody: there is no second chance to read it, so it stays until it is closed on purpose. */
export function NewPassword({ name, password, expiresAt, onClose }: Readonly<{ name: string; password: string; expiresAt?: string; onClose: () => void }>) {
  const { title, body, until, copy } = WORDS.password;
  return (
    <Dialog
      open
      onClose={onClose}
      closeOnBackdrop={false}
      closeOnEscape={false}
      showCloseButton={false}
      size="md"
      title={title}
      description={body(name)}
      footer={<div className="lab-modal-actions"><NeuronButton type="button" variant="primary" onClick={onClose}>{WORDS.done}</NeuronButton></div>}
    >
      <p className="rs-password"><code>{password}</code><CopyButton value={password} label={copy} /></p>
      {expiresAt && <p className="rs-note">{until(formatDateTime(expiresAt))}</p>}
    </Dialog>
  );
}
