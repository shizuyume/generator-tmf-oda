import { useState } from 'react';
import { MousePointerClick, X } from 'lucide-react';
import { NeuronToggle } from 'neudela';
import MultiChoice from '../components/form/MultiChoice';
import { hasOptions, takesAnswer, takesFiles } from '../fill/engine';
import type { FormField, FormSection } from '../fill/engine';
import Facts from './Facts';
import Limits from './Limits';
import Options from './Options';
import Rules from './Rules';
import { AnswerInput, Choose, Line, Lines } from './controls';
import { fieldsIn, withField, withSection } from './definition';
import type { Desk } from './desk';
import { KIND_ICONS } from './kinds';
import { choicesOf, titleOf } from './sentences';
import type { Found, Part } from './sentences';
import { WORDS } from './text';

const T = WORDS.settings;

/** The answer that is there from the start. */
function First({ desk, field, error }: Readonly<{ desk: Desk; field: FormField; error?: string }>) {
  const { definition: d, change } = desk;
  const { code, type, defaultValue: value = '' } = field;
  const set = (v: string) => change(withField(d, code, { defaultValue: v }), { as: `defaultValue ${code}` });
  if (type === 'checkbox') return <NeuronToggle size="sm" label={T.firstTicked} checked={value === 'true'} onChange={(on) => set(on ? 'true' : '')} />;
  if (type !== 'multi_select') return <AnswerInput definition={d} field={field} label={T.first} none={T.nothing} help={T.firstHelp} error={error} setting="first" value={value} onChange={set} />;
  return (
    <div data-setting="first">
      <MultiChoice label={T.first} look="checkboxes" options={choicesOf(d, field)} value={value ? value.split(',') : []} onChange={(v) => set(v.join())} error={error} helperText={T.firstHelp} />
    </div>
  );
}

const TEXTS = ['short_text', 'long_text'];
/** What can be typed has an example. */
const TYPED = [...TEXTS, 'number', 'decimal'];

/** What a question has: only what means something for its kind. */
function FieldSettings({ desk, field, faults }: Readonly<{ desk: Desk; field: FormField; faults: Found[] }>) {
  const { definition: d, change, settle, move } = desk;
  const { code, type, label, content = '', placeholder = '', required, format } = field;
  const set = (values: Partial<FormField>, as?: string) => change(withField(d, code, values), { as: as && `${as} ${code}` });
  const wrong = (part: Part) => faults.find((x) => x.part === part && !x.missing)?.text;
  const answered = takesAnswer(type);
  const text = TEXTS.includes(type);
  const [more] = useState(!!(placeholder || field.defaultValue || (text && (field.minValue || field.maxValue))));

  const limits = (
    <div className="bd-group">
      <Limits desk={desk} field={field} />
      {[wrong('limits'), wrong('files')].map((why) => why && <p key={why} className="neuron-helper-text neuron-helper-text--error" role="alert">{why}</p>)}
    </div>
  );
  const said = { setting: 'content', value: content, onChange: (v: string) => set({ content: v }, 'content') };

  return (
    <>
      <div className="bd-settings__main">
        <Lines label={type === 'checkbox' ? T.statement : answered ? T.question : T.heading} setting="name" maxLength={500} value={label} onChange={(v) => set({ label: v }, 'label')} onDone={() => settle(code)} />
        {(type === 'instruction' || type === 'static_information') && <Lines {...said} label={T.content} rows={3} />}
        {type === 'section_header' && <Lines {...said} label={T.description} placeholder={T.optional} />}
        {hasOptions(type) && <Options desk={desk} field={field} error={wrong('options')} />}
        {answered && (
          <NeuronToggle
            size="sm"
            label={T.mandatory}
            description={type === 'checkbox' ? T.mandatoryTick : T.mandatoryHelp}
            checked={!!required}
            onChange={(on) => set({ required: on, ...(on && field.minFiles === 0 ? { minFiles: 1 } : {}) })}
          />
        )}
        {answered && !text && type !== 'digital_signature' && limits}
        {answered && <Lines {...said} label={T.help} help={T.helpHelp} rows={1} />}
        {format && <p className="bd-note">{wrong('pattern') ?? T.pattern} <button type="button" className="bd-add" data-setting="pattern" onClick={() => set({ format: undefined })}>{T.removePattern}</button></p>}
        {answered && !takesFiles(type) && (
          <details className="bd-more" open={more || !!wrong('first') || (text && !!wrong('limits'))}>
            <summary>{T.more}</summary>
            <div className="bd-group">
              {TYPED.includes(type) && <Line label={T.example} help={T.exampleHelp} maxLength={255} value={placeholder} onChange={(v) => set({ placeholder: v }, 'placeholder')} />}
              <First desk={desk} field={field} error={wrong('first')} />
              {text && limits}
            </div>
          </details>
        )}
        {d.sections.length > 1 && (
          <Choose
            label={T.section}
            value={field.sectionCode}
            options={d.sections.map((s) => ({ value: s.code, label: titleOf(d, { kind: 'section', code: s.code }) }))}
            onChange={(section) => move({ kind: 'field', code }, { section, index: fieldsIn(d, section).length })}
          />
        )}
      </div>
      <Rules desk={desk} spot={{ kind: 'field', code }} />
    </>
  );
}

function SectionSettings({ desk, section }: Readonly<{ desk: Desk; section: FormSection }>) {
  const { definition: d, change, settle } = desk;
  const { code, name, description = '' } = section;
  return (
    <>
      <div className="bd-settings__main">
        <Line label={T.name} setting="name" maxLength={200} value={name} onChange={(v) => change(withSection(d, code, { name: v }), { as: `name ${code}` })} onDone={() => settle(code)} />
        <Lines label={T.description} placeholder={T.optional} maxLength={1000} value={description} onChange={(v) => change(withSection(d, code, { description: v }), { as: `description ${code}` })} />
      </div>
      <Rules desk={desk} spot={{ kind: 'section', code }} />
    </>
  );
}

/** The settings of what is picked: beside the form, or over the lower part of it where there is less room. */
export default function Settings({ desk, faults }: Readonly<{ desk: Desk; faults: Found[] }>) {
  const { definition: d, picked, open, fixed, close } = desk;
  const field = picked?.kind === 'field' ? d.fields.find((f) => f.code === picked.code) : undefined;
  const section = picked?.kind === 'section' ? d.sections.find((s) => s.code === picked.code) : undefined;
  const Icon = field && KIND_ICONS[field.type];
  return (
    <aside
      className={`bd-settings${open && (field || section) ? ' is-open' : ''}`}
      data-pane="settings"
      aria-label={T.title}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        close();
      }}
    >
      {!field && !section && <p className="bd-settings__none"><MousePointerClick size={20} aria-hidden="true" />{fixed ? WORDS.fixed.choose : T.pick}</p>}
      {(field || section) && (
        <>
          <header className="bd-settings__head">
            <h2>{Icon && <Icon size={16} aria-hidden="true" />}{field ? WORDS.kinds[field.type].name : WORDS.sectionWord}</h2>
            <button type="button" className="bd-tool bd-settings__close" aria-label={T.close} title={T.close} onClick={close}><X size={18} aria-hidden="true" /></button>
          </header>
          <div key={picked!.code} className="bd-settings__body">
            {fixed && <Facts d={d} spot={picked!} />}
            {!fixed && field && <FieldSettings desk={desk} field={field} faults={faults.filter((x) => x.spot?.kind === 'field' && x.spot.code === field.code)} />}
            {!fixed && section && <SectionSettings desk={desk} section={section} />}
          </div>
        </>
      )}
    </aside>
  );
}
