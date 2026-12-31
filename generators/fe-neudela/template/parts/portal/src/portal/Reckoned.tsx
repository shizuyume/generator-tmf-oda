import { useEffect, useState } from 'react';
import { useWatch } from 'react-hook-form';
import type { Control } from 'react-hook-form';
import { buildPayload } from '../resource/payload';
import type { FieldConfig, ResourceConfig } from '../resource/types';
import type { Values } from '../resource/values';
import { ApiError, isAborted } from '../service/api';
import { formatNumber } from '../components/list-table/format';
import { amountText, moneyText } from './format';
import type { PortalService } from './service';
import { WORDS } from './text';

// What the front door works out of a form while it is filled in, such as what an order comes to: asked of the same
// address that saves it, which then stops before it writes. It is asked once everything it needs is filled in.

const WAIT_MS = 350;

const isFilled = (v: any) => v !== undefined && v !== null && v !== '' && !(typeof v === 'object' && !Array.isArray(v) && !v.id);
/** Everything that has to be filled in is, also in the rows of a list. */
function isComplete(fields: readonly FieldConfig[], payload: Record<string, any>, values: Values): boolean {
  return Object.entries(payload).every(([key, node]) => {
    const field = fields.find((f) => [node.from, node.lovRef, node.array].includes(f.name)) as (FieldConfig & { minItems?: unknown; required?: unknown; item?: { fields: FieldConfig[] } }) | undefined;
    const value = values[key];
    if (!field?.item) return !field?.required || isFilled(value);
    const rows = (value ?? []) as Values[];
    return (rows.length > 0 || !field.minItems) && rows.every((row) => isComplete(field.item!.fields, node.item, row));
  });
}

export default function Reckoned({ config, control, edit }: Readonly<{ config: ResourceConfig; control: Control<any>; edit: boolean }>) {
  const { told = [], reckon } = config.service as unknown as PortalService;
  return edit || !told.length || !config.form ? null : <Sums config={config} control={control} told={told} reckon={reckon} />;
}

function Sums({ config, control, told, reckon }: Readonly<{ config: ResourceConfig; control: Control<any>; told: NonNullable<PortalService['told']>; reckon: PortalService['reckon'] }>) {
  const values = useWatch({ control }) as Values;
  const payload = buildPayload(config.form!, values);
  const asked = isComplete(config.form!.fields, config.form!.payload as Record<string, any>, payload) ? JSON.stringify(payload) : '';
  const [sums, setSums] = useState<{ of: string; computed: Record<string, any>; why?: string } | null>(null);
  useEffect(() => {
    if (!asked) { setSums(null); return undefined; }
    const request = new AbortController();
    const wait = setTimeout(() => {
      reckon(JSON.parse(asked), request.signal).then((computed) => setSums({ of: asked, computed }), (err: unknown) => {
        // why it has no price is worth more than no price
        if (!isAborted(err)) setSums({ of: asked, computed: {}, ...(err instanceof ApiError && err.problem === 'need' ? { why: err.problems?.map((p) => p.message).join(' ') } : {}) });
      });
    }, WAIT_MS);
    return () => { clearTimeout(wait); request.abort(); };
  }, [asked, reckon]);
  return (
    <dl className="po-reckoned" aria-live="polite" aria-busy={!!sums && sums.of !== asked}>
      {told.map(({ name, title, kind }) => {
        const value = sums?.computed[name];
        const text = value === undefined || value === null ? undefined : kind === 'money' ? moneyText(value.value ?? value, value.unit) : kind === 'quantity' ? amountText(value.value ?? value.amount ?? value, value.unit ?? value.units) : typeof value === 'number' ? formatNumber(value) : String(value);
        return <div key={name}><dt>{title}</dt><dd>{text ?? <span className="po-reckoned__none">{sums?.why ?? WORDS.reckoned}</span>}</dd></div>;
      })}
    </dl>
  );
}
