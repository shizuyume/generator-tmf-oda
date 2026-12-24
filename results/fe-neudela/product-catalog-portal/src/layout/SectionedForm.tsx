import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { countErrors } from '../components/form/FormDialog';
import { DetailTabs } from '../components/detail/DetailTabs';
import type { FieldConfig } from '../resource/types';
import { TEXT } from '../text';
import { itemsOf } from './arrange';
import { Rows, spanStyle } from './Rows';
import type { ArrangedRow, ArrangedSection, FormNavigation } from './types';

/** A list and a checkbox sit in a box of their own; yes / no is a field like the others. */
function cellClass(field: FieldConfig): string {
  if (field.kind === 'repeatable') return 'fl-cell fl-cell--boxed';
  return field.kind === 'boolean' && !field.control ? 'fl-cell fl-cell--boolean' : 'fl-cell';
}

interface SectionProps {
  section: ArrangedSection;
  fields: FieldConfig[];
  navigation: FormNavigation;
  active: string;
  idPrefix: string;
  /** Fields of the section in error. */
  errors: number;
  renderField: (field: FieldConfig) => ReactNode;
}

function Section({ section: s, fields, navigation, active, idPrefix, errors, renderField }: Readonly<SectionProps>) {
  const tab = navigation === 'tabs';
  const body = (
    <div className="fl-grid">
      {s.fields.map(({ field, spans }) => {
        const config = fields.find((f) => f.name === field)!;
        return (
          <div key={field} className={cellClass(config)} style={spanStyle(spans)}>
            {renderField(config)}
          </div>
        );
      })}
    </div>
  );
  const heading = (
    <>
      <h2 className="fl-section__title" id={`${idPrefix}-title-${s.key}`}>{s.title}</h2>
      {s.description && <p className="fl-section__desc">{s.description}</p>}
    </>
  );
  return (
    <section
      className="fl-section"
      hidden={navigation !== 'scroll' && s.key !== active}
      {...(tab
        ? { role: 'tabpanel', id: `${idPrefix}-panel-${s.key}`, 'aria-labelledby': `${idPrefix}-tab-${s.key}` }
        : { 'aria-labelledby': `${idPrefix}-title-${s.key}` })}
    >
      {/* a tab already names its section */}
      {navigation === 'scroll' && s.collapsed ? (
        <details open={errors > 0 || undefined}>
          <summary>{heading}</summary>
          {body}
        </details>
      ) : (
        <>
          {tab ? s.description && <p className="fl-section__desc">{s.description}</p> : heading}
          {body}
        </>
      )}
    </section>
  );
}

/**
 * The form body as laid out in the YAML: sections in rows and columns, or one at a time behind tabs
 * or steps. There every section stays mounted (only hidden), so validation covers them all; what
 * `showWhen` leaves out is not here at all.
 */
export function SectionPanels({
  rows,
  fields,
  navigation,
  active,
  onActiveChange,
  idPrefix,
  errors,
  renderField,
}: Readonly<{
  rows: ArrangedRow<ArrangedSection>[];
  fields: FieldConfig[];
  navigation: FormNavigation;
  active: string;
  onActiveChange: (key: string) => void;
  idPrefix: string;
  errors: Record<string, unknown>;
  renderField: (field: FieldConfig) => ReactNode;
}>) {
  const sections = itemsOf(rows);
  const errorsIn = (s: ArrangedSection) => s.fields.reduce((n, f) => n + countErrors(errors[f.field]), 0);
  const current = sections.findIndex((s) => s.key === active);
  const panel = (s: ArrangedSection) => (
    <Section key={s.key} section={s} fields={fields} navigation={navigation} active={active} idPrefix={idPrefix} errors={errorsIn(s)} renderField={renderField} />
  );

  return (
    <div className="fl-form">
      {navigation === 'tabs' && (
        <DetailTabs
          idPrefix={idPrefix}
          ariaLabel={TEXT.form.sections}
          value={active}
          onChange={onActiveChange}
          tabs={sections.map((s) => ({ key: s.key, label: s.title, ...(errorsIn(s) ? { count: errorsIn(s), danger: true } : {}) }))}
        />
      )}

      {navigation === 'steps' && (
        <ol className="fl-steps">
          {sections.map((s, i) => (
            <li key={s.key} className={`fl-step${i === current ? ' is-active' : ''}${i < current ? ' is-done' : ''}`}>
              {/* back is free; forward goes through Next, which checks the step */}
              <button type="button" disabled={i > current} aria-current={i === current ? 'step' : undefined} onClick={() => onActiveChange(s.key)}>
                <span className="fl-step__dot" aria-hidden="true">{i < current ? <Check size={14} /> : i + 1}</span>
                {s.title}
              </button>
            </li>
          ))}
        </ol>
      )}

      {navigation === 'scroll' ? <Rows rows={rows} render={panel} /> : sections.map(panel)}
    </div>
  );
}
