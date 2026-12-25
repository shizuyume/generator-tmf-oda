import { PAGES } from '../app/pages';
import type { useAccess } from '../service/access';
import { isOneOf } from '../service/jsonpath';

// The access reviews in which somebody still has to decide something.

type May = ReturnType<typeof useAccess>['may'];

/** The page with the items of the reviews, if this app has them and the user decides about some. */
export const itemsPage = (may: May) => Object.values(PAGES).find((p) => p.review && may(p.service, p.review.decide) && may(PAGES[p.review.period.page].service, 'list'));

export interface WaitingReview {
  id: string;
  name: string;
  /** Until when, as the service has it: a day, or a moment. */
  due?: string;
  /** How many items wait for this user. */
  left: number;
}

/** Reviews that are open at the same time: there are never many. */
const MOST = 20;

/** Those that wait for `me`, what is due first at the top. */
export async function waitingReviews(items: NonNullable<ReturnType<typeof itemsPage>>, me: string, signal?: AbortSignal): Promise<WaitingReview[]> {
  const { period, reviewer, decision, undecided } = items.review!;
  const { service, title } = PAGES[period.page];
  const { data } = await service.list({
    limit: MOST, fields: ['id', title, period.due].filter(Boolean).join(), filter: `$[?(${isOneOf(period.open.field, [period.open.value])})]`, ...(period.due ? { sort: period.due } : {}),
  }, signal);
  const reviews = await Promise.all(data.map(async (r): Promise<WaitingReview> => {
    const mine = [isOneOf(`${period.by}.id`, [String(r.id)]), isOneOf(`${reviewer}.id`, [me]), isOneOf(decision, [undecided])].join(' && ');
    const { total } = await items.service.list({ limit: 1, fields: 'id', filter: `$[?(${mine})]` }, signal);
    return { id: String(r.id), name: String(r[title] ?? ''), due: period.due && r[period.due], left: total };
  }));
  return reviews.filter((r) => r.left > 0);
}
