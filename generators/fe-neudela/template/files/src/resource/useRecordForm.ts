import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { ACCESS } from '../app/env';
import type { ToastSeverity } from '../components/Toast';
import { itemsOf } from '../layout/arrange';
import { hiddenFields } from '../layout/conditions';
import { ApiError, getErrorMessage } from '../service';
import { TEXT } from '../text';
import type { FormScopeValue } from './formScope';
import { attributeName } from './names';
import { SOURCE, attributeLabel, attributeOf, buildPatch, buildPayload, changedMeanwhile, fieldPaths, guardError, notKept, valuesFromRecord } from './payload';
import { leftAlone, lowerFirst, plain } from './rules';
import { fieldFor, serverProblems } from './serverErrors';
import { findTwin } from './twins';
import type { Twin } from './twins';
import type { ResourceConfig } from './types';
import { emptyGroups, emptyItem, newItem, withoutUnused } from './values';
import type { Values } from './values';

// Creating or editing one record: validation, the request, and what the service makes of it.
// A refusal goes back to the fields it is about. An edit PATCHes only what changed, and asks
// first when someone else changed the same attributes since the form was opened. So does a name
// another record already has.

/** The search for a record of the same name must not hold up saving for longer. */
const TWIN_TIMEOUT_MS = 5_000;

/** A key nobody else uses. (`crypto.randomUUID` is only there on https and localhost.) */
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export interface Conflict {
  patch: Values;
  /** The record as it is now. */
  latest: Values;
  /** The attributes both sides changed. */
  changed: string[];
}

/** A value that should be the record's own, and the record that has it already. */
export interface TakenField {
  field: string;
  label: string;
  twin: Twin;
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
  /** After a successful save (or an unchanged edit), with what to tell the user and the record as it was saved. */
  onSaved: (message: string, severity?: ToastSeverity, record?: Values) => Promise<void>;
  onError: (message: string) => void;
}>) {
  // rendered only for configs with a form (and an edit block when editing)
  const form = config.form!;
  const edit = record ? form.edit! : null;
  const fields = useMemo(
    () => (edit ? form.fields.filter((f) => edit.fields.includes(f.name)) : form.fields),
    [edit, form.fields],
  );
  const sections = useMemo(() => itemsOf(config.layout?.form?.rows ?? []), [config.layout]);
  const defaults = useMemo(
    () => (record ? { ...emptyItem(fields), ...valuesFromRecord(form, record) } : newItem(fields)),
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
  const [taken, setTaken] = useState<TakenField[]>([]);
  const busy = useRef(false);
  const submitted = useRef<Values>({});
  /** What was sent to create the record: sent again unchanged, with its key, it cannot create a second one. */
  const tried = useRef<{ values: string; body: Values; key: string }>(null);
  const isOpen = useRef(open);
  useEffect(() => {
    isOpen.current = open;
    return () => { isOpen.current = false; };
  }, [open]);

  // Start every open from a clean form (also after a successful create).
  useEffect(() => {
    if (!open) return;
    reset(record ? defaults : newItem(fields)); // a default may be today
    setAttempt(0);
    setNotes([]);
    setConflict(null);
    setTaken([]);
    tried.current = null;
    // only on open (or a different record)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, record, reset]);

  const recordId = record ? String(record.id) : undefined;
  const { list: findRecords } = config.service;
  const twinOf = useCallback<FormScopeValue['twinOf']>(async (name, value, signal) => {
    const attribute = attributeOf(form, name);
    // a service that cannot answer does not keep anyone from saving
    return attribute ? findTwin(findRecords, attribute, value, { exceptId: recordId, signal }).catch(() => null) : null;
  }, [findRecords, form, recordId]);

  const opened = edit ? defaults : null;
  const noun = config.list.card.noun[0];
  const scope = useMemo<FormScopeValue>(
    () => ({ opened, noun, twinOf, recheck: (name) => { void trigger(name); }, settled: (name) => clearErrors(name) }),
    [opened, noun, twinOf, trigger, clearErrors],
  );

  /** The fields whose value should be the record's own (`rule`), but which another record has. Only what was changed is looked up. */
  const takenFields = async (values: Values, rule: 'warning' | 'error'): Promise<TakenField[]> => {
    const asked = fields.flatMap((f) => ('unique' in f && f.unique === rule && plain(values[f.name]) !== plain(opened?.[f.name]) && plain(values[f.name]) ? [f] : []));
    const found = await Promise.all(asked.map((f) => twinOf(f.name, String(values[f.name]), AbortSignal.timeout(TWIN_TIMEOUT_MS))));
    return asked.flatMap((f, i) => (found[i] ? [{ field: f.name, label: lowerFirst(f.label), twin: found[i] }] : []));
  };

  const invalid = (names: string[]) => {
    setAttempt((n) => n + 1);
    onInvalid(names);
  };

  const mark = (problems: { path: string; message: string }[], type: string) => {
    problems.forEach(({ path, message }) => setError(path, { type, message }));
    invalid(problems.map(({ path }) => path.split('.')[0]));
  };

  /** What the user knows an attribute as: by its field, else as the page calls it. */
  const called = (attribute: string) => {
    const label = attributeLabel(form, attribute);
    return label === attribute ? attributeName(config, attribute) ?? label : label;
  };

  /** The service said no: its complaints go to their fields, the rest to the summary or a toast. */
  const refused = (err: unknown) => {
    // signed out: the app asks to sign in again, and there is nothing else to say
    if (ACCESS && err instanceof ApiError && err.kind === 'unauthorized') return;
    const problems = serverProblems(err);
    if (problems.length === 0) {
      onError(getErrorMessage(err));
      return;
    }
    const paths = fieldPaths(form, submitted.current);
    const placed = problems.map((p) => ({ ...p, path: fieldFor(p.attribute, paths) }));
    const onField = (p: (typeof placed)[number]) => !!p.path && shown(p.path.split('.')[0]);
    setNotes(placed.filter((p) => !onField(p)).map((p) => (p.attribute ? `${called(p.attribute.split(/[.[]/)[0])}: ${p.message}` : p.message)));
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
    if (lost.length > 0) await onSaved(TEXT.form.notKept(lost.join(', ')), 'warning', saved as Values);
    else await onSaved(message, undefined, saved as Values);
  };

  /** `decided` = the record as it was when the user chose what to keep. */
  const update = async (patch: Values, decided?: Values, tries = 1): Promise<void> => {
    const id = String(record!.id);
    const latest = decided ?? await config.service.get?.(id);
    if (latest && !decided) {
      const changed = changedMeanwhile(form, patch, record!, latest);
      if (changed.length > 0) {
        setConflict({ patch, latest, changed });
        return;
      }
    }
    let saved: unknown;
    try {
      saved = await config.service.patch!(id, patch, latest);
    } catch (err) {
      // changed in the very moment of saving: look at the record once more
      if (tries >= 3 || !(err instanceof ApiError) || err.kind !== 'modified') throw err;
      await update(patch, undefined, tries + 1);
      return;
    }
    await finish(edit!.toast, patch, saved);
  };

  const send = async (values: Values) => {
    if (edit) {
      const patch = buildPatch(form, record!, defaults, values);
      if (Object.keys(patch).length === 0) await onSaved(edit.noChanges);
      else await update(patch);
      return;
    }
    const entered = JSON.stringify(values);
    if (tried.current?.values !== entered) tried.current = { values: entered, body: buildPayload(form, values), key: newKey() };
    const { body, key } = tried.current;
    await finish(form.toast, body, await config.service.create!(body, key));
  };

  /** What of the form goes to the service: a field that is not on screen stays as the record has it, or empty. */
  const sendable = (entered: Values, hidden: Set<string>): Values => {
    const before = opened ?? emptyItem(fields);
    const values = { ...entered, ...Object.fromEntries([...hidden].map((name) => [name, before[name]])) };
    return withoutUnused(fields, values, (v) => !edit || (v !== values && v[SOURCE] === undefined));
  };

  const save = (entered: Values) => once(async () => {
    const hidden = hiddenFields(sections, entered);
    const values = sendable(entered, hidden);
    submitted.current = values;
    const exempt = (path: string) => hidden.has(path.split('.')[0]) || leftAlone(opened, values, path);
    const empty = emptyGroups(fields, values).filter(({ path }) => !exempt(path));
    if (empty.length > 0) {
      mark(empty, 'required');
      return;
    }
    const guard = guardError(form, values, exempt);
    if (guard) {
      onError(guard);
      return;
    }
    // sent before without an answer: a record of the same name may well be this one
    if (tried.current?.values === JSON.stringify(values)) {
      await send(values);
      return;
    }
    const refusals = await takenFields(values, 'error');
    if (refusals.length > 0) {
      mark(refusals.map(({ field, label }) => ({ path: field, message: TEXT.twin.taken(noun, label) })), 'unique');
      return;
    }
    const doubts = await takenFields(values, 'warning');
    // closed while the service was being asked: nothing is saved
    if (!isOpen.current) return;
    if (doubts.length > 0) setTaken(doubts);
    else await send(values);
  });

  /** The user's answer to "this may already exist". */
  const settleTwin = (saveAnyway: boolean) => {
    setTaken([]);
    if (saveAnyway) void once(() => send(submitted.current));
  };

  const validate = handleSubmit(save, (failed) => invalid(Object.keys(failed)));
  const submit = (e: FormEvent<HTMLFormElement>) => {
    // what the service said about the last try no longer counts
    clearErrors();
    setNotes([]);
    return validate(e);
  };

  /** The user's answer to a conflict: overwrite, leave the other version of those attributes, or go back. */
  const settle = (keep: 'mine' | 'theirs' | 'back') => {
    const { patch, changed, latest } = conflict!;
    setConflict(null);
    if (keep === 'back') return;
    const rest = keep === 'mine' ? patch : Object.fromEntries(Object.entries(patch).filter(([key]) => !changed.includes(key)));
    const left = Object.keys(rest).some((key) => !('now' in form.payload[key]));
    void once(() => (left ? update(rest, latest) : onSaved(edit!.noChanges)));
  };

  return { form, edit, fields, control, errors, isDirty, trigger, clearErrors, attempt, saving, notes, submit, scope, conflict, settle, taken, settleTwin };
}
