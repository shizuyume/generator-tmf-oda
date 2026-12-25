/** A field of a form, as far as its size goes. */
interface SizedField {
  kind: string;
  control?: string;
  fields?: readonly SizedField[];
  item?: { fields: readonly SizedField[] };
}

export function containerFor(fields: readonly SizedField[]): 'sm' | 'md' | 'lg' | 'page';
