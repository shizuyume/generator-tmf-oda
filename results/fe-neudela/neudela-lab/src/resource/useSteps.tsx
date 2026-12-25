import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ACCESS } from '../app/env';
import type { ToastSeverity } from '../components/Toast';
import { ApiError, getErrorMessage } from '../service';
import { NewPassword, StepForm, StepQuestion } from './StepDialog';
import { at } from './expr';
import { recordName } from './names';
import { usePlace } from './place';
import { refusalOf } from './refusal';
import type { ActionConfig, ResourceConfig } from './types';

type Rec = Record<string, any>;

/** Signed out: the app asks to sign in again, and there is nothing else to say. */
const isSignedOut = (err: unknown) => !!ACCESS && err instanceof ApiError && err.kind === 'unauthorized';

/** The refusal of a step in the user's words. What belongs to a field stays with it: the form puts it there. */
function told(err: unknown, message: string): unknown {
  if (!(err instanceof ApiError) || err.problems || isSignedOut(err)) return err;
  return new ApiError(err.kind, message, { status: err.status });
}

/**
 * Takes steps with records: asks what a step needs, sends it once with the revision the user has seen, and
 * says what became of it. `onChanged` = the records on screen have to be read again; `onCopy` = there is a new one.
 */
export function useSteps({ config, onMessage, onChanged, onCopy }: Readonly<{
  config: ResourceConfig;
  onMessage: (message: string, severity?: ToastSeverity) => void;
  onChanged: () => Promise<void>;
  onCopy: (id: string) => void;
}>): { start: (action: ActionConfig, record: Rec) => void; dialog: ReactNode } {
  const [asked, setAsked] = useState<{ action: ActionConfig; record: Rec } | null>(null);
  const [password, setPassword] = useState<{ name: string; password: string; expiresAt?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const { unsaved } = usePlace();

  const send = async (action: ActionConfig, record: Rec, body: object, key?: string) => {
    let result: Rec | undefined;
    try {
      result = await config.service.act!(String(record.id), action.name, body, record, key);
    } catch (err) {
      const { message, stale } = refusalOf(err);
      if (stale) {
        setAsked(null);
        await onChanged();
      }
      throw told(err, message);
    }
    unsaved.current = false; // what was filled in has been sent
    setAsked(null);
    if (action.name === config.login?.reset) {
      setPassword({ name: recordName(config, record), password: String(result?.password ?? ''), expiresAt: result?.expiresAt });
      void onChanged();
      return;
    }
    await onChanged();
    onMessage(action.toast);
    if (action.copy && result?.id) onCopy(String(result.id));
  };

  /** A step that needs no more than a click. */
  const run = async (action: ActionConfig, record: Rec) => {
    if (running.current) return; // the second click of a double click
    running.current = true;
    setBusy(true);
    try {
      await send(action, record, {});
    } catch (err) {
      if (!isSignedOut(err)) onMessage(getErrorMessage(err), 'error');
    } finally {
      running.current = false;
      setBusy(false);
      setAsked(null);
    }
  };

  const start = (action: ActionConfig, record: Rec) => {
    if (action.form || action.reason || action.confirm) setAsked({ action, record });
    else void run(action, record);
  };

  const close = useCallback(() => setAsked(null), []);
  const question = asked && { action: asked.action, name: recordName(config, asked.record), onClose: close };
  return {
    start,
    dialog: (
      <>
        {question && (question.action.form || question.action.reason
          ? <StepForm key={question.action.name} {...question} config={config} record={asked!.record} send={(body, key) => send(asked!.action, asked!.record, body, key)} onError={(message) => onMessage(message, 'error')} />
          : <StepQuestion {...question} busy={busy} onConfirm={() => void run(asked!.action, asked!.record)} />)}
        {password && <NewPassword {...password} onClose={() => setPassword(null)} />}
      </>
    ),
  };
}

/** What the service says can be done with the record as it is on screen; undefined until it has, or when it does not say. */
export function useAnswer({ actions, service, status }: ResourceConfig, record: Rec | null): string[] | undefined {
  const [answer, setAnswer] = useState<{ about: string; names: string[] }>();
  const asks = !!actions && !!service.actions;
  // while it is asked again about a record that is still in the same status, what it said stays
  const about = record ? `${record.id} ${status ? String(at(record, status)) : ''}` : '';
  useEffect(() => {
    if (!asks || !record) return undefined;
    const request = new AbortController();
    // without an answer the status and the rights decide what is offered, and the service refuses the rest
    service.actions!(String(record.id), request.signal).then((names) => setAnswer({ about, names }), () => {});
    return () => request.abort();
  }, [asks, service, record, about]);
  return answer?.about === about ? answer.names : undefined;
}
