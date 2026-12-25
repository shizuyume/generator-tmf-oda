import { useState } from 'react';
import type { ToastSeverity } from '../components/Toast';
import type { FormProblem } from '../fill/engine';
import { StepForm, StepQuestion } from '../resource/StepDialog';
import { usePlace } from '../resource/place';
import { refusalOf } from '../resource/refusal';
import type { ActionConfig, ResourceConfig } from '../resource/types';
import { ApiError, getErrorMessage } from '../service';
import type { Keeping } from './keeping';
import { WORDS } from './text';

/**
 * Puts the form in force: asks what is to be known about it, and says what it does. What the service finds wrong
 * with the form goes back to where it is (`onFound`).
 */
export default function Publish({ config, action, name, keeping, onFound, onStale, onDone, onClose, onMessage }: Readonly<{
  config: ResourceConfig;
  action: ActionConfig;
  name: string;
  keeping: Keeping;
  onFound: (problems: FormProblem[]) => void;
  /** The form is no longer as it is on screen. */
  onStale: (modified: boolean) => Promise<void>;
  onDone: () => void;
  onClose: () => void;
  onMessage: (message: string, severity?: ToastSeverity) => void;
}>) {
  const { unsaved } = usePlace();
  const [busy, setBusy] = useState(false);

  const send = async (body: object, key?: string) => {
    try {
      await config.service.act!(String(keeping.record.id), action.name, body, keeping.record, key);
    } catch (err) {
      const { message, stale } = refusalOf(err);
      const found = err instanceof ApiError && err.problem === 'definition' ? err.problems : undefined;
      if (!found && !stale) throw err; // next to its field, or as a message
      unsaved.current = false;
      onClose();
      if (found) onFound(found.map(({ path, code = '' }) => ({ path: keeping.shownAs(path), code })));
      else await onStale(err instanceof ApiError && err.kind === 'modified');
      onMessage(found ? WORDS.publish.refused : message, found ? 'warning' : 'error');
      return;
    }
    unsaved.current = false; // what was filled in has been sent
    onMessage(action.toast);
    onDone();
  };

  const asked = { action: { ...action, confirm: WORDS.publish.confirm }, name, onClose };
  if (action.form || action.reason) return <StepForm {...asked} config={config} record={keeping.record} send={send} onError={(message) => onMessage(message, 'error')} />;
  const confirm = async () => {
    setBusy(true);
    try {
      await send({});
    } catch (err) {
      onMessage(getErrorMessage(err), 'error');
      setBusy(false);
    }
  };
  return <StepQuestion {...asked} busy={busy} onConfirm={() => { void confirm(); }} />;
}
