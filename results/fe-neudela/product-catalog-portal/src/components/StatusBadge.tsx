import { NeuronBadge } from 'neudela';
import type { NeuronBadgeVariant } from 'neudela';

// Lifecycle values used across the TMF APIs. Most of these attributes are free text, so any other
// value is shown in gray. Compared without case, spaces, "-" and "_" ("inProgress" = "In progress").
const VALUES: [NeuronBadgeVariant, string][] = [
  ['success', 'active launched completed done succeeded approved available enabled cleared'],
  ['info', 'instudy indesign acknowledged inprogress planned initialized running'],
  ['warning', 'intest pending held suspended pendingactive partial'],
  ['error', 'rejected failed cancelled canceled aborted terminated raised'],
];
const VARIANT = new Map(VALUES.flatMap(([variant, names]) => names.split(' ').map((n) => [n, variant] as const)));

/** "inProgress" → "In progress"; values that already read as words stay as they are. */
const readable = (s: string) => (/^[a-z]+([A-Z][a-z]*)*$/.test(s) ? s.charAt(0).toUpperCase() + s.slice(1).replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`) : s);

/** The colour goes by the value; `label` = what it is called, when it has a name of its own. */
export default function StatusBadge({ status, label = status }: Readonly<{ status: string; label?: string }>) {
  return <NeuronBadge variant={VARIANT.get(status.toLowerCase().replace(/[\s_-]/g, '')) ?? 'gray'} size="sm" pill>{label === status ? readable(status) : label}</NeuronBadge>;
}
