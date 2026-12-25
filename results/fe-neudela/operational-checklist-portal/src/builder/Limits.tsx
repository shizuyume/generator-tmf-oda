import MultiChoice from '../components/form/MultiChoice';
import type { FormField } from '../fill/engine';
import { AnswerInput, Choose, Line, NumberLine } from './controls';
import { optionsOf, withField, withFiles } from './definition';
import type { Desk } from './desk';
import { WORDS } from './text';

const T = WORDS.settings;

export const fileKind = (mimeType: string) => T.fileTypes[mimeType] ?? mimeType.split('/').pop()!.toUpperCase();

/** A small number, picked. One that is there and not offered is offered as well. */
function Count({ label, value, from, to, none, onChange, setting }: Readonly<{ label: string; value?: number; from: number; to: number; none?: string; onChange: (n?: number) => void; setting?: string }>) {
  const offered = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const all = [...new Set([...offered, ...(value === undefined ? [] : [value])])].sort((a, b) => a - b);
  return (
    <Choose
      label={label}
      setting={setting}
      value={value === undefined ? '' : String(value)}
      options={[...(none === undefined ? [] : [{ value: '', label: none }]), ...all.map((n) => ({ value: String(n), label: String(n) }))]}
      onChange={(v) => onChange(v === '' ? undefined : Number(v))}
    />
  );
}

const number = (value?: string) => (value ? Number(value) : undefined);
const text = (n?: number) => (n === undefined ? undefined : String(n));

/** Which answers a question accepts, besides something of its kind. */
export default function Limits({ desk, field }: Readonly<{ desk: Desk; field: FormField }>) {
  const { definition: d, change } = desk;
  const { code, type, minValue = '', maxValue = '' } = field;
  const set = (values: Partial<FormField>, as?: string) => change(withField(d, code, values), { as: as && `${as} ${code}` });
  const min = { value: minValue, setting: 'limits', onChange: (v: string) => set({ minValue: v }, 'minValue') };
  const max = { value: maxValue, onChange: (v: string) => set({ maxValue: v }, 'maxValue') };

  switch (type) {
    case 'number': case 'decimal':
      return (
        <>
          <div className="bd-two">
            <NumberLine {...min} label={T.min.number} whole={type === 'number'} />
            <NumberLine {...max} label={T.max.number} whole={type === 'number'} />
          </div>
          <div className="bd-two">
            <Line label={T.unit} placeholder={T.unitExample} maxLength={50} value={field.unit ?? ''} onChange={(v) => set({ unit: v }, 'unit')} />
            {type === 'decimal' && <Count label={T.decimals} value={field.decimalPlaces} from={1} to={4} none={T.anyDecimals} onChange={(n) => set({ decimalPlaces: n })} />}
          </div>
        </>
      );
    case 'short_text': case 'long_text':
      return (
        <div className="bd-two">
          <NumberLine {...min} label={T.min.text} whole />
          <NumberLine {...max} label={T.max.text} whole />
        </div>
      );
    case 'date': case 'time': case 'date_time':
      return (
        <>
          <AnswerInput {...min} definition={d} field={field} label={T.min.time} none={T.nothing} />
          <AnswerInput {...max} definition={d} field={field} label={T.max.time} none={T.nothing} />
        </>
      );
    case 'rating':
      return (
        <div className="bd-two">
          <Count label={T.min.scale} setting="limits" value={number(minValue) ?? 1} from={0} to={1} onChange={(n) => set({ minValue: text(n) })} />
          <Count label={T.max.scale} value={number(maxValue) ?? 5} from={3} to={10} onChange={(n) => set({ maxValue: text(n) })} />
        </div>
      );
    case 'multi_select': {
      const most = Math.max(2, optionsOf(d, code).length);
      return (
        <div className="bd-two">
          <Count label={T.min.choice} setting="limits" value={number(minValue)} from={1} to={most} none={T.unlimited} onChange={(n) => set({ minValue: text(n) })} />
          <Count label={T.max.choice} value={number(maxValue)} from={1} to={most} none={T.unlimited} onChange={(n) => set({ maxValue: text(n) })} />
        </div>
      );
    }
    case 'photo_upload': case 'file_attachment': {
      const [fewest, largest] = type === 'photo_upload' ? [T.min.photos, T.max.photos] : [T.min.files, T.max.files];
      const kinds = type === 'photo_upload' ? ['image/jpeg', 'image/png'] : ['application/pdf', 'image/jpeg', 'image/png'];
      return (
        <>
          <div className="bd-two">
            {/* none at least is the same as one: it is only counted once there is one */}
            <Count label={fewest} setting="limits" value={field.minFiles || (field.required && field.minFiles === 0 ? 0 : 1)} from={1} to={10} onChange={(n) => set({ minFiles: n })} />
            <Count label={largest} value={field.maxFiles} from={1} to={20} none={T.unlimited} onChange={(n) => set({ maxFiles: n })} />
          </div>
          <div data-setting="files">
            <MultiChoice
              label={T.files}
              look="checkboxes"
              required
              options={kinds.map((value) => ({ value, label: fileKind(value) }))}
              value={d.files.filter((x) => x.fieldCode === code).map((x) => x.mimeType)}
              onChange={(types) => change(withFiles(d, code, types))}
            />
          </div>
        </>
      );
    }
    default: return null;
  }
}
