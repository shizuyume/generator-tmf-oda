import { NeuronBadge } from 'neudela';
import type { NeuronBadgeVariant } from 'neudela';

// TMF620 lifecycle values; lifecycleStatus is free text, so any other value is shown in gray.
const VARIANT: Record<string, NeuronBadgeVariant> = {
  'in study': 'info',
  'in design': 'info',
  'in test': 'warning',
  active: 'success',
  launched: 'success',
  rejected: 'error',
  retired: 'gray',
  obsolete: 'gray',
};

export default function StatusBadge({ status }: Readonly<{ status: string }>) {
  return <NeuronBadge variant={VARIANT[status.toLowerCase()] ?? 'gray'} size="sm" pill>{status}</NeuronBadge>;
}
