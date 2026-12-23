import { contains, quoted } from '../service/jsonpath';
import type { ResourceService } from './types';
import { plain } from './rules';

// Is there another record with this name already? The generated services have no unique constraint
// (and answer `name=` with everything that contains it), so the app looks for one before saving.
// Two people saving at the same moment still get two: only a constraint in the database can tell.

export interface Twin {
  id: string;
  value: string;
}

const PAGE = 50;

/**
 * Another record that has `value` in `attribute`, however it is capitalised or spaced; null when
 * there is none. `exceptId` = the record being edited.
 */
export async function findTwin(
  list: ResourceService['list'],
  attribute: string,
  value: string,
  { exceptId, signal }: { exceptId?: string; signal?: AbortSignal } = {},
): Promise<Twin | null> {
  const text = value.trim().replace(/\s+/g, ' ');
  const ask = async (condition: string) => {
    const { data, total } = await list({ offset: 0, limit: PAGE, fields: `id,${attribute}`, filter: `$[?(${condition})]` }, signal);
    const same = data.find((r) => String(r.id) !== exceptId && plain(r[attribute]) === plain(text));
    return { twin: same ? { id: String(same.id), value: String(same[attribute]) } : null, more: total > data.length };
  };
  const near = await ask(contains(attribute, text));
  // more records contain it than fit on a page: the one spelled exactly the same can still be asked for
  return near.twin ?? (near.more ? (await ask(`@.${attribute}==${quoted(text)}`)).twin : null);
}
