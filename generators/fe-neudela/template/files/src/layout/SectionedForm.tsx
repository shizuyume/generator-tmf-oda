import type { CSSProperties, ReactNode } from 'react';
import { Check } from 'lucide-react';
import { countErrors } from '../components/form/FormDialog';
import { DetailTabs } from '../components/detail/DetailTabs';
import type { FieldConfig } from '../resource/types';
import type { FormNavigation, ResolvedSection } from './types';

/** The sections that still hold a field (the edit form has fewer fields than create). */
export const sectionsWith = (sections: ResolvedSection[], names: string[]): ResolvedSection[] => sections
  .map((s) => ({ ...s, fields: s.fields.filter((f) => names.includes(f.field)) }))
  .filter((s) => s.fields.length > 0);

const BOXED = new Set<FieldConfig['kind']>(['repeatable']);

/**
 * The form body as laid out in the YAML: sections on a 12-column grid, reached by scrolling, tabs
 * or steps. Every section stays mounted (only hidden), so values and validation cover them all.
 */
export function SectionPanels({
  sections,
  fields,
  navigation,
  active,
  onActiveChange,
  idPrefix,
  errors,
  renderField,
}: Readonly<{
  sections: ResolvedSection[];
  fields: FieldConfig[];
  navigation: FormNavigation;
  active: string;
  onActiveChange: (key: string) => void;
  idPrefix: string;
  errors: Record<string, unknown>;
  renderField: (field: FieldConfig) => ReactNode;
}>) {
  const errorsIn = (s: ResolvedSection) => s.fields.reduce((n, f) => n + countErrors(errors[f.field]), 0);
  const current = sections.findIndex((s) => s.key === active);

  return (
    <div className="fl-form">
      {navigation === 'tabs' && (
        <DetailTabs
          idPrefix={idPrefix}
          ariaLabel="Form sections"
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

      {sections.map((s) => {
        const tab = navigation === 'tabs';
        const body = (
          <div className="fl-grid">
            {s.fields.map(({ field, span }) => {
              const config = fields.find((f) => f.name === field)!;
              return (
                <div
                  key={field}
                  className={`fl-cell fl-cell--${config.kind}${BOXED.has(config.kind) ? ' fl-cell--boxed' : ''}`}
                  style={{ '--fl-span': span } as CSSProperties}
                >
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
            key={s.key}
            className="fl-section"
            hidden={navigation !== 'scroll' && s.key !== active}
            {...(tab
              ? { role: 'tabpanel', id: `${idPrefix}-panel-${s.key}`, 'aria-labelledby': `${idPrefix}-tab-${s.key}` }
              : { 'aria-labelledby': `${idPrefix}-title-${s.key}` })}
          >
            {/* a tab already names its section */}
            {navigation === 'scroll' && s.collapsed ? (
              <details open={errorsIn(s) > 0 || undefined}>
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
      })}
    </div>
  );
}
