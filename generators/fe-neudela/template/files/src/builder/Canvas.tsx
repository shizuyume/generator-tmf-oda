import { memo, useMemo } from 'react';
import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, Asterisk, Copy, Eye, EyeOff, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { FormView } from '../fill/FormView';
import { takesAnswer } from '../fill/engine';
import type { Definition, FormField, FormFile, FormOption, FormRule } from '../fill/engine';
import { Grip } from './controls';
import { fieldsIn, firstAnswers, optionsOf, rulesAbout, sameSpot, withoutBlanks } from './definition';
import type { Position, Spot } from './definition';
import { keyOf, rowKeys, rowsOf } from './desk';
import type { Desk } from './desk';
import { dragRow } from './dragging';
import { KIND_ICONS } from './kinds';
import { ruleText, titleOf } from './sentences';
import type { Found } from './sentences';
import { WORDS } from './text';

// The form as whoever fills it in will see it, section by section. Every question is a card that says what kind it
// is, whether it is mandatory and when it is shown.

const nothing = () => {};
const never = async () => {};

/** The question itself, only to be looked at. */
const Sketch = memo(({ field, options, files }: { field: FormField; options: FormOption[]; files: FormFile[] }) => {
  const alone = useMemo<Definition>(() => ({
    sections: [{ code: field.sectionCode, name: '' }],
    fields: [{ ...field, label: field.label.trim() || WORDS.noQuestion }],
    options: options.map((o, i) => ({ ...o, label: o.label.trim() || WORDS.settings.option(i + 1) })),
    files,
    rules: [],
    conditions: [],
  }), [field, options, files]);
  return (
    <div className={field.label.trim() ? 'bd-sketch' : 'bd-sketch bd-sketch--blank'} inert>
      <FormView definition={alone} answers={firstAnswers([field])} files={{}} onAnswer={nothing} onAddFile={never} onRemoveFile={never} />
    </div>
  );
}, (a, b) => a.field === b.field && alike(a.options, b.options) && alike(a.files, b.files));
const alike = (a: object[], b: object[]) => a.length === b.length && a.every((x, i) => x === b[i]);

const RULE_ICONS = { show: Eye, hide: EyeOff, require: Asterisk };
function When({ d, rules }: Readonly<{ d: Definition; rules: FormRule[] }>) {
  return rules.map((r) => {
    const Icon = RULE_ICONS[r.action];
    return <p key={r.code} className="bd-when"><Icon size={14} aria-hidden="true" /><span>{ruleText(d, r)}</span></p>;
  });
}

const Wrong = ({ faults }: Readonly<{ faults: Found[] }>) => faults.map((x) => <p key={x.text} className="bd-wrong"><TriangleAlert size={14} aria-hidden="true" /><span>{x.text}</span></p>);

/** What can be done with a card, as buttons on it. */
function Tools({ desk, spot, name }: Readonly<{ desk: Desk; spot: Spot; name: string }>) {
  const tool = (part: string, label: string, icon: ReactNode, act: () => void) => (
    <button type="button" className="bd-tool" data-part={part} aria-label={label} title={label.split(':')[0]} onClick={act}>{icon}</button>
  );
  return (
    <div className="bd-tools">
      {tool('up', WORDS.up(name), <ArrowUp size={16} />, () => desk.step(spot, -1))}
      {tool('down', WORDS.down(name), <ArrowDown size={16} />, () => desk.step(spot, 1))}
      {tool('copy', WORDS.copy(name), <Copy size={16} />, () => desk.duplicate(spot))}
      {tool('remove', WORDS.remove(name), <Trash2 size={16} />, () => desk.remove(spot))}
    </div>
  );
}

/** The part of a card that is there for a section and for a question: how it is picked, moved and told. */
function Head({ desk, spot, rows, name, more, faults, children }: Readonly<{ desk: Desk; spot: Spot; rows: Spot[]; name: string; more: string; faults: Found[]; children: ReactNode }>) {
  const { definition: d, picked, fixed } = desk;
  const here = sameSpot(spot, picked);
  const rules = rulesAbout(d, spot);
  const Title = spot.kind === 'section' ? 'h2' : 'h3';
  return (
    <div className="bd-card__head">
      {!fixed && <Grip label={WORDS.grip(name)} stop={here} onDrag={(e) => dragRow(desk, spot, e)} onStep={(by) => desk.step(spot, by)} />}
      <Title className="bd-card__title">
        <button
          type="button"
          className="bd-card__main"
          data-part="main"
          tabIndex={here || (!picked && sameSpot(spot, rows[0])) ? 0 : -1}
          aria-current={here || undefined}
          aria-label={[name, more, ...rules.map((r) => ruleText(d, r)), ...faults.map((x) => x.text)].join('. ')}
          onClick={(e) => desk.pick(spot, e.detail === 0 ? 'settings' : undefined)}
          onKeyDown={rowKeys(desk, spot, rows)}
        >
          {children}
        </button>
      </Title>
      {here && !fixed && <Tools desk={desk} spot={spot} name={name} />}
    </div>
  );
}

const classOf = (kind: string, desk: Desk, spot: Spot) => `bd-card bd-card--${kind}${sameSpot(spot, desk.picked) ? ' is-picked' : ''}`;

/** The whole form, and where something can be added to it. */
export default function Canvas({ desk, faults, onAdd }: Readonly<{ desk: Desk; faults: Found[]; onAdd: (at?: Position) => void }>) {
  const { picked, fixed } = desk;
  const d = useMemo(() => withoutBlanks(desk.definition), [desk.definition]);
  const rows = rowsOf(d);
  const wrongAt = (spot: Spot) => faults.filter((x) => sameSpot(x.spot, spot));

  const card = (f: FormField, i: number, all: FormField[]) => {
    const spot: Spot = { kind: 'field', code: f.code };
    const Icon = KIND_ICONS[f.type];
    const { name } = WORDS.kinds[f.type];
    return (
      <li key={f.code} className={classOf('field', desk, spot)} data-spot={keyOf(spot)} data-drop="field">
        <Head desk={desk} spot={spot} rows={rows} name={titleOf(d, spot)} more={`${name}${f.required ? WORDS.mandatoryPart : ''}`} faults={wrongAt(spot)}>
          <span className="bd-kind"><Icon size={14} aria-hidden="true" />{name}</span>
          {f.required && <span className="bd-tag">{WORDS.mandatory}</span>}
        </Head>
        <Sketch field={f} options={optionsOf(d, f.code)} files={d.files.filter((x) => x.fieldCode === f.code)} />
        <When d={d} rules={rulesAbout(d, spot)} />
        <Wrong faults={wrongAt(spot)} />
        {sameSpot(spot, picked) && !fixed && i < all.length - 1 && (
          <button type="button" className="bd-insert" onClick={() => onAdd({ section: f.sectionCode, index: i + 1 })}><Plus size={14} aria-hidden="true" />{WORDS.addAfter}</button>
        )}
      </li>
    );
  };

  return (
    <div className={`bd-canvas${fixed ? ' bd-canvas--fixed' : ''}${desk.open ? ' bd-canvas--under' : ''}`} data-pane="canvas" role="region" aria-label={WORDS.canvas}>
      {d.sections.map((s) => {
        const spot: Spot = { kind: 'section', code: s.code };
        const fields = fieldsIn(d, s.code);
        const name = titleOf(d, spot);
        return (
          <section key={s.code} className="bd-section" aria-label={name}>
            <div className={classOf('section', desk, spot)} data-spot={keyOf(spot)} data-drop="section">
              <Head desk={desk} spot={spot} rows={rows} name={name} more={WORDS.questions(fields.filter((f) => takesAnswer(f.type)).length)} faults={wrongAt(spot)}>
                <span className="bd-section__name">{name}</span>
              </Head>
              {s.description && <p className="bd-section__about">{s.description}</p>}
              <When d={d} rules={rulesAbout(d, spot)} />
              <Wrong faults={wrongAt(spot)} />
            </div>
            <ol className="bd-cards">{fields.map(card)}</ol>
            {!fixed && (
              <button type="button" className="fm-add bd-add-field" aria-label={WORDS.addTo(name)} onClick={() => onAdd({ section: s.code, index: fields.length })}>
                <Plus size={16} aria-hidden="true" />{WORDS.addQuestion}
              </button>
            )}
          </section>
        );
      })}
      {d.sections.length === 0 && (
        <div className="bd-empty">
          <h2>{WORDS.empty}</h2>
          {!fixed && <p>{WORDS.emptyHelp}</p>}
          {!fixed && <button type="button" className="fm-add" onClick={() => onAdd()}><Plus size={16} aria-hidden="true" />{WORDS.addQuestion}</button>}
        </div>
      )}
      {!fixed && <button type="button" className="fm-add bd-add-section" onClick={desk.addSection}><Plus size={16} aria-hidden="true" />{WORDS.addSection}</button>}
      {!fixed && rows.length > 0 && <p className="bd-keys">{WORDS.keys}</p>}
    </div>
  );
}
