import { useId } from 'react';
import { Plus, X } from 'lucide-react';
import { operatorsOf, takesAnswer } from '../fill/engine';
import type { FormCondition, FormRule, Operator } from '../fill/engine';
import { AnswerInput, Choose } from './controls';
import { addCondition, addRule, comparesWith, conditionOn, conditionsOf, rulesAbout, targetOf, triggersFor, withCondition, withRule, without } from './definition';
import type { Spot } from './definition';
import type { Desk } from './desk';
import { operatorText, titleOf } from './sentences';
import { WORDS } from './text';

const T = WORDS.rules;

/** One condition: a question that comes before, and what its answer has to be. */
function Condition({ desk, rule, condition, n }: Readonly<{ desk: Desk; rule: FormRule; condition: FormCondition; n: number }>) {
  const { definition: d, change } = desk;
  const trigger = d.fields.find((f) => f.code === condition.triggerFieldCode)!;
  const before = triggersFor(d, targetOf(rule));
  // in a form from elsewhere it may come too late, and is still what is asked for
  const triggers = before.includes(trigger) ? before : [...before, trigger];
  const { operator, value = '', valueTo = '' } = condition;
  const range = operator === 'in_range' || operator === 'out_of_range';
  const set = (next: Partial<FormCondition>, as?: string) => change(withCondition(d, condition, { ...condition, ...next }), { as: as && `${as} ${rule.code} ${n}` });
  return (
    <li className="bd-condition" role="group" aria-label={T.group(n)}>
      <div className="bd-condition__head">
        <Choose
          label={T.question}
          setting={n === 1 ? 'rules' : undefined}
          value={trigger.code}
          options={triggers.map((f) => ({ value: f.code, label: titleOf(d, { kind: 'field', code: f.code }), note: d.sections.find((s) => s.code === f.sectionCode)!.name }))}
          onChange={(code) => change(withCondition(d, condition, conditionOn(d, rule.code, triggers.find((f) => f.code === code)!)))}
        />
        <button type="button" className="bd-tool" aria-label={T.remove(n)} title={T.remove(n)} onClick={() => change(without(d, [condition]), { said: T.removed, focus: { part: 'rules' } })}><X size={16} aria-hidden="true" /></button>
      </div>
      <div className={range ? 'bd-condition__is bd-condition__is--range' : 'bd-condition__is'}>
        <Choose
          label={T.comparison}
          value={operator}
          options={operatorsOf(trigger.type).map((o) => ({ value: o, label: operatorText(trigger, o) }))}
          // what it is compared with stays, if it is compared at all
          onChange={(o) => change(withCondition(d, condition, { ...conditionOn(d, rule.code, trigger, o as Operator), ...(comparesWith(o as Operator) && value ? { value } : {}) }))}
        />
        {comparesWith(operator) && <AnswerInput definition={d} field={trigger} label={range ? T.from : T.value} value={value} onChange={(v) => set({ value: v }, 'value')} />}
        {range && <AnswerInput definition={d} field={trigger} label={T.to} value={valueTo} onChange={(v) => set({ valueTo: v }, 'valueTo')} />}
      </div>
    </li>
  );
}

/** When a question or a section is shown, hidden or mandatory. */
export default function Rules({ desk, spot }: Readonly<{ desk: Desk; spot: Spot }>) {
  const id = useId();
  const { definition: d, change } = desk;
  const rules = rulesAbout(d, spot);
  const field = spot.kind === 'field' ? d.fields.find((f) => f.code === spot.code) : undefined;
  const can = triggersFor(d, spot).length > 0;
  const has = (...actions: FormRule['action'][]) => rules.some((r) => actions.includes(r.action));
  const offered = (['show', 'hide', 'require'] as const).filter((a) => (a === 'require' ? field && takesAnswer(field.type) && !field.required && !has('require') : !has('show', 'hide')));
  return (
    <section className="bd-rules" aria-labelledby={id}>
      <h3 id={id} className="bd-settings__part">{T.title}</h3>
      {rules.map((rule) => {
        const conditions = conditionsOf(d, rule);
        return (
          <div key={rule.code} className="bd-rule" role="group" aria-label={T.head[rule.action]}>
            <p className="bd-rule__head">{T.head[rule.action]}</p>
            {conditions.length > 1 && (
              <Choose
                label={T.joinLabel}
                quiet
                value={rule.conjunction ?? 'and'}
                options={(['and', 'or'] as const).map((v) => ({ value: v, label: T.join[v] }))}
                onChange={(v) => change(withRule(d, rule, { conjunction: v as 'and' | 'or' }))}
              />
            )}
            <ol>{conditions.map((c, i) => <Condition key={`${rule.code} ${i}`} desk={desk} rule={rule} condition={c} n={i + 1} />)}</ol>
            <button type="button" className="bd-add" onClick={() => change(addCondition(d, rule))}><Plus size={16} aria-hidden="true" />{T.addCondition}</button>
          </div>
        );
      })}
      {rules.length === 0 && <p className="bd-note">{can ? T.always : T.none}</p>}
      {can && offered.length > 0 && (
        <div className="bd-rules__add">
          {offered.map((a, i) => (
            <button key={a} type="button" className="bd-add" data-setting={rules.length === 0 && i === 0 ? 'rules' : undefined} onClick={() => change(addRule(d, spot, a), { focus: { part: 'rules' } })}>
              <Plus size={16} aria-hidden="true" />{T.add[a]}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
