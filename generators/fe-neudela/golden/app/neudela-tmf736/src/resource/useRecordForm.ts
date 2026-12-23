import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import type { ToastSeverity } from '../components/Toast';
import { ApiError, getErrorMessage } from '../service';
import { TEXT } from '../text';
import { attributeLabel, buildPatch, buildPayload, changedMeanwhile, fieldPaths, guardError, notKept, valuesFromRecord } from './payload';
import { fieldFor, serverProblems } from './serverErrors';
import type { ResourceConfig } from './types';
import { emptyGroups, emptyItem } from './values';
import type { Values } from './values';

// Creating or editing one record: validation, the request, and what the service makes of it.
// A refusal goes back to the fields it is about. An edit PATCHes only what changed, and asks
// first when someone else changed the same attributes since the form was opened.

export interface Conflict {
  patch: Values;
  /** The record as it is now. */
  latest: Values;
  /** The attributes both sides changed. */
  changed: string[];
}

export function useRecordForm({
  config,
  open,
  record,
  shown,
  onInvalid,
  onSaved,
  onError,
}: Readonly<{
  config: ResourceConfig;
  open: boolean;
  /** The record to edit; absent = create. */
  record?: Values | null;
  /** Names of the fields on screen: a problem with any other one is told in the summary. */
  shown: (name: string) => boolean;
  /** Submitting failed on these fields. */
  onInvalid: (names: string[]) => void;
  /** After a successful save (or an unchanged edit), with what to tell the user. */
  onSaved: (message: string, severity?: ToastSeverity) => Promise<void>;
  onError: (message: string) => void;
}>) {
  // rendered only for configs with a form (and an edit block when editing)
  const form = config.form!;
  const edit = record ? form.edit! : null;
  const fields = useMemo(
    () => (edit ? form.fields.filter((f) => edit.fields.includes(f.name)) : form.fields),
    [edit, form.fields],
  );
  const defaults = useMemo(
    () => ({ ...emptyItem(fields), ...(record ? valuesFromRecord(form, record) : {}) }),
    [fields, form, record],
  );
  const { control, handleSubmit, reset, trigger, setError, clearErrors, formState: { errors, isDirty } } = useForm<Values>({
    defaultValues: defaults,
    mode: form.validateOn === 'touched' ? 'onTouched' : 'onSubmit',
  });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const busy = useRef(false);
  const submitted = useRef<Values>({});

  // Start every open from a clean form (also after a successful create).
  useEffect(() => {
    if (!open) return;
    reset(defaults);
    setAttempt(0);
    setNotes([]);
    setConflict(null);
    // only on open (or a different record)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, record, reset]);

  const invalid = (names: string[]) => {
    setAttempt((n) => n + 1);
    onInvalid(names);
  };

  const mark = (problems: { path: string; message: string }[], type: string) => {
    problems.forEach(({ path, message }) => setError(path, { type, message }));
    invalid(problems.map(({ path }) => path.split('.')[0]));
  };

  /** The service said no: its complaints go to their fields, the rest to the summary or a toast. */
  const refused = (err: unknown) => {
    const problems = serverProblems(err);
    if (problems.length === 0) {
      onError(getErrorMessage(err));
      return;
    }
    const paths = fieldPaths(form, submitted.current);
    const placed = problems.map((p) => ({ ...p, path: fieldFor(p.attribute, paths) }));
    const onField = (p: (typeof placed)[number]) => !!p.path && shown(p.path.split('.')[0]);
    setNotes(placed.filter((p) => !onField(p)).map((p) => (p.attribute ? `${attributeLabel(form, p.attribute.split(/[.[]/)[0])}: ${p.message}` : p.message)));
    mark(placed.filter(onField).map((p) => ({ path: p.path!, message: p.message })), 'server');
  };

  /** One save at a time: a second click or Enter while the first is under way does nothing. */
  const once = async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      await work();
    } catch (err) {
      refused(err);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const finish = async (message: string, sent: Values, saved: unknown) => {
    const lost = notKept(form, sent, saved).map((key) => attributeLabel(form, key));
    if (lost.length > 0) await onSaved(TEXT.form.notKept(lost.join(', ')), 'warning');
    else await onSaved(message);
  };

  const update = async (patch: Values, { decided = false, again = false } = {}): Promise<void> => {
    const id = String(record!.id);
    if (!decided && config.service.get) {
      const latest = await config.service.get(id);
      const changed = changedMeanwhile(form, patch, record!, latest);
      if (changed.length > 0) {
        setConflict({ patch, latest, changed });
        return;
      }
    }
    let saved: unknown;
    try {
      saved = await config.service.patch!(id, patch);
    } catch (err) {
      // changed in the very moment of saving: compare once more before giving up
      if (again || !(err instanceof ApiError) || err.kind !== 'modified') throw err;
      await update(patch, { decided, again: true });
      return;
    }
    await finish(edit!.toast, patch, saved);
  };

  const save = (values: Values) => once(async () => {
    submitted.current = values;
    const empty = emptyGroups(fields, values);
    if (empty.length > 0) {
      mark(empty, 'required');
      return;
    }
    const guard = guardError(form, values);
    if (guard) {
      onError(guard);
      return;
    }
    if (edit) {
      const patch = buildPatch(form, record!, defaults, values);
      if (Object.keys(patch).length === 0) await onSaved(edit.noChanges);
      else await update(patch);
      return;
    }
    const body = buildPayload(form, values);
    await finish(form.toast, body, await config.service.create!(body));
  });

  const validate = handleSubmit(save, (failed) => invalid(Object.keys(failed)));
  const submit = (e: FormEvent<HTMLFormElement>) => {
    // what the service said about the last try no longer counts
    clearErrors();
    setNotes([]);
    return validate(e);
  };

  /** The user's answer to a conflict: overwrite, leave the other version of those attributes, or go back. */
  const settle = (keep: 'mine' | 'theirs' | 'back') => {
    const { patch, changed } = conflict!;
    setConflict(null);
    if (keep === 'back') return;
    const rest = keep === 'mine' ? patch : Object.fromEntries(Object.entries(patch).filter(([key]) => !changed.includes(key)));
    const left = Object.keys(rest).some((key) => !('now' in form.payload[key]));
    void once(() => (left ? update(rest, { decided: true }) : onSaved(edit!.noChanges)));
  };

  return { form, edit, fields, control, errors, isDirty, trigger, attempt, saving, notes, submit, conflict, settle };
}
