import type { ComponentProps } from 'react';
import ChoiceGroup from './ChoiceGroup';

/** A number on a scale, every step in sight. The one chosen has a tick as well as another colour. */
export default function Rating({ min, max, ...group }: Readonly<{ min: number; max: number } & Omit<ComponentProps<typeof ChoiceGroup>, 'look' | 'options'>>) {
  const steps = Array.from({ length: max - min + 1 }, (_, i) => String(min + i));
  return <ChoiceGroup {...group} look="rating" options={steps.map((value) => ({ value, label: value }))} />;
}
