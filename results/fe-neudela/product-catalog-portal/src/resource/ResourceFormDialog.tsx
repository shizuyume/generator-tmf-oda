import { memo, useEffect, useState } from 'react';
import { FormDialog, FormGrid, countErrors } from '../components/form/FormDialog';
import { focusProblem } from '../components/form/focusProblem';
import type { ToastSeverity } from '../components/Toast';
import { itemsOf } from '../layout/arrange';
import { FormPage } from '../layout/FormPage';
import { SectionPanels } from '../layout/SectionedForm';
import { useShown } from '../layout/useShown';
import ConflictDialog from './ConflictDialog';
import TwinDialog from './TwinDialog';
import { FormField } from './fields';
import type { Lookups } from './fields';
import { FormScope } from './formScope';
import { usePlace } from './place';
import { fillRow } from './render';
import type { FieldConfig, RefFieldConfig, ResourceConfig, ScalarFieldConfig } from './types';
import { useLookups } from './useLookups';
import { useRecordForm } from './useRecordForm';
import { lookupsIn } from './values';
import type { Values } from './values';

// The create / edit form of a resource, from its form config: in a dialog, or as a page when the
// layout says so. Create follows the resource's FVO, edit (given a record) its MVO: the user never
// types an id, UUID or href — every reference is picked from its lookup (LOV), which fills id +
// name. @type / @referredType come from the payload spec; id and href from the backend.

type TopFieldConfig = ScalarFieldConfig | RefFieldConfig;
type FieldGroup =
  | { kind: 'single'; field: FieldConfig }
  | { kind: 'grid'; fields: TopFieldConfig[] }
  | { kind: 'checks'; fields: TopFieldConfig[] };

const SHORT = new Set(['text', 'url', 'enum', 'date', 'number', 'ref']);

/**
 * Layout of the dialog body: consecutive short fields (text, url, enum, date, number, ref) share
 * a two-column grid in a wide dialog, consecutive checkboxes share one box; everything else is
 * one row. A lone short field keeps the full width.
 */
function groupFields(fields: FieldConfig[], width: 'wide' | 'narrow'): FieldGroup[] {
  const out: FieldGroup[] = [];
  let run: TopFieldConfig[] = [];
  let runKind: 'grid' | 'checks' | null = null;
  const flush = () => {
    if (run.length >= 2 || (runKind === 'checks' && run.length === 1)) out.push({ kind: runKind!, fields: run });
    else run.forEach((f) => out.push({ kind: 'single', field: f }));
    run = [];
    runKind = null;
  };
  for (const f of fields) {
    const box = f.kind === 'boolean' && !f.control;
    const kind = box ? 'checks' : (SHORT.has(f.kind) || f.kind === 'boolean') && width === 'wide' ? 'grid' : null;
    if (kind && kind === runKind) {
      run.push(f as TopFieldConfig);
      continue;
    }
    flush();
    if (kind) {
      runKind = kind;
      run = [f as TopFieldConfig];
    } else {
      out.push({ kind: 'single', field: f });
    }
  }
  flush();
  return out;
}

/** Leaving asks first while something is not saved; closing the tab makes the browser ask. */
function useUnsaved(dirty: boolean) {
  const { unsaved } = usePlace();
  useEffect(() => {
    unsaved.current = dirty;
    if (!dirty) return undefined;
    const hold = (e: BeforeUnloadEvent) => { if (unsaved.current) e.preventDefault(); };
    window.addEventListener('beforeunload', hold);
    return () => {
      window.removeEventListener('beforeunload', hold);
      unsaved.current = false;
    };
  }, [dirty, unsaved]);
}

function ResourceFormDialog({
  config,
  open,
  record,
  onClose,
  onSaved,
  onError,
}: Readonly<{
  config: ResourceConfig;
  open: boolean;
  /** The record to edit; absent = create. */
  record?: Values | null;
  onClose: () => void;
  /** After a successful save (or an unchanged edit), with the toast to show and the record as it was saved. */
  onSaved: (toast: string, severity?: ToastSeverity, record?: Values) => Promise<void>;
  onError: (message: string) => void;
}>) {
  const layout = config.layout?.form;
  // the first section with an error opens, so the outlined field is on screen
  const [activeSection, setActiveSection] = useState<string>();
  const { form, edit, fields: all, control, errors, isDirty, trigger, clearErrors, attempt, saving, notes, submit, scope, conflict, settle, taken, settleTwin } = useRecordForm({
    config,
    open,
    record,
    shown: (name) => fields.some((f) => f.name === name) && (!layout || sections.some((s) => s.fields.some((f) => f.field === name))),
    onInvalid: (names) => {
      const first = sections.find((s) => s.fields.some((f) => names.includes(f.field)));
      if (first) setActiveSection(first.key);
    },
    onSaved,
    onError,
  });
  useUnsaved(open && isDirty);
  const { listHref } = usePlace();
  const { fields, rows } = useShown(control, clearErrors, all, layout?.rows);
  const sections = itemsOf(rows);
  const lookups: Lookups = { state: useLookups(config.lookups, lookupsIn(fields), open), fns: config.lookups };
  const active = sections.some((s) => s.key === activeSection) ? activeSection! : sections[0]?.key;

  const renderField = (field: FieldConfig) => (
    <FormField key={field.name} control={control} field={field} lookups={lookups} />
  );

  const shared = {
    title: edit && record ? fillRow(edit.title, record) : form.title,
    description: edit ? edit.description : form.description,
    formId: edit ? edit.formId : form.formId,
    submitLabel: edit ? edit.submitLabel : form.submitLabel,
    submitting: saving,
    onSubmit: submit,
    onClose,
    errorCount: attempt > 0 ? countErrors(errors) : 0,
    notes,
    submitAttempt: attempt,
  };
  const panels = layout && (
    <SectionPanels
      rows={rows}
      fields={fields}
      navigation={layout.navigation}
      active={active}
      onActiveChange={setActiveSection}
      idPrefix={shared.formId}
      errors={attempt > 0 || layout.navigation === 'steps' ? errors : {}}
      renderField={renderField}
    />
  );
  const questions = (
    <>
      {edit && <ConflictDialog form={form} conflict={conflict} onSettle={settle} />}
      <TwinDialog noun={scope.noun} taken={taken} onSettle={settleTwin} />
    </>
  );

  if (layout?.mode === 'page') {
    if (!open) return null;
    const step = sections.findIndex((s) => s.key === active);
    return (
      <FormScope.Provider value={scope}>
        <FormPage
          {...shared}
          breadcrumbRoot={config.detail?.breadcrumbRoot ?? config.list.title}
          rootHref={listHref}
          steps={layout.navigation === 'steps' ? {
            index: step,
            count: sections.length,
            onBack: () => setActiveSection(sections[step - 1].key),
            onNext: async () => {
              if (await trigger(sections[step].fields.map((f) => f.field))) setActiveSection(sections[step + 1].key);
              else requestAnimationFrame(() => focusProblem(document.getElementById(shared.formId)!)); // once the messages are there
            },
          } : undefined}
        >
          {panels}
        </FormPage>
        {questions}
      </FormScope.Provider>
    );
  }

  return (
    <FormScope.Provider value={scope}>
      <FormDialog {...shared} open={open} width={form.width}>
        {panels || groupFields(fields, form.width).map((group) => {
          if (group.kind === 'single') return renderField(group.field);
          const inside = group.fields.map(renderField);
          return group.kind === 'checks'
            ? <div key={group.fields[0].name} className="fm-checks">{inside}</div>
            : <FormGrid key={group.fields[0].name} columns={2}>{inside}</FormGrid>;
        })}
      </FormDialog>
      {questions}
    </FormScope.Provider>
  );
}

export default memo(ResourceFormDialog);
