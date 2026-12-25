import { Suspense, lazy, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { NeuronAlert } from 'neudela';
import { LOOKUPS } from '../app/lookups';
import { PAGES } from '../app/pages';
import type { ToastSeverity } from '../components/Toast';
import { loadAgain, tryAgain } from '../fresh';
import { withLayout } from '../layout';
import { useAccess } from '../service/access';
import { TEXT } from '../text';
import ResourcePage from './ResourcePage';
import { LinksContext } from './place';
import type { Links, Place } from './place';
import { withoutCreate } from './permitted';
import { boundTo, referringTo } from './related';
import type { Parent } from './related';
import type { RelatedConfig, ResourceConfig } from './types';

/** Only services with access rights have reviews of them. */
const ReviewPanel = lazy(() => import('../access/ReviewPanel').catch(loadAgain));

interface Props {
  related: RelatedConfig;
  parent: Parent & { record: Record<string, any> };
  onMessage: (message: string, severity?: ToastSeverity) => void;
  /** Something was added, changed or deleted there. */
  onChange: () => void;
}
interface Ways {
  onOpen?: (id: string, form?: Place['form']) => void;
  hrefOf?: (id: string) => string;
}

/** The records of another page that refer to this one: its list with all it can do. In the app itself its rows lead to that page; inside another app, which has no such page, a record opens in the tab. */
export default function RelatedRecords(props: Readonly<Props>) {
  const links = useContext(LinksContext);
  return links ? <Linked {...props} links={links} /> : <Records {...props} />;
}

function Linked({ links, ...props }: Readonly<Props & { links: Links }>) {
  const navigate = useNavigate();
  const { page } = props.related;
  const onOpen = useCallback((id: string, form?: Place['form']) => { void navigate(`${links.recordOf(page, id)}${form ? `/${form}` : ''}`); }, [navigate, links, page]);
  // with the path the app lives at, which navigate() adds itself
  const hrefOf = useCallback((id: string) => `${links.home.href.replace(/\/$/, '')}${links.recordOf(page, id)}`, [links, page]);
  return <Records {...props} onOpen={onOpen} hrefOf={hrefOf} />;
}

/** Whether a new one can refer to this record: the form only offers some, such as the version that is in use. */
function offers({ form }: ResourceConfig, by: string, record: Record<string, any>): boolean {
  const field = form?.fields.find((f) => f.name === by);
  const lookup = field?.kind === 'ref' ? LOOKUPS[field.lookup] : undefined;
  return !lookup || !('where' in lookup) || Object.entries(lookup.where ?? {}).every(([key, value]) => record[key] === value);
}

function Records({ related, parent: { id, name, record }, onMessage, onChange, onOpen, hrefOf }: Readonly<Props & Ways>) {
  const [page, setPage] = useState<ResourceConfig | 'failed' | null>(null);
  useEffect(() => {
    let here = true;
    related.load().catch(loadAgain).then(
      ({ config }) => { if (here) setPage(withLayout(related.page, config)); },
      () => { if (here) setPage('failed'); },
    );
    return () => { here = false; };
  }, [related]);
  const takesNew = !!page && page !== 'failed' && offers(page, related.by, record);
  const config = useMemo(() => {
    if (!page || page === 'failed') return null;
    const bound = boundTo({ id, name }, related, page);
    return takesNew ? bound : { ...bound, list: { ...bound.list, card: withoutCreate(bound.list.card) } };
  }, [page, related, id, name, takesNew]);

  if (page === 'failed') return <NeuronAlert variant="danger" title={TEXT.page.failed} description={TEXT.page.help} actions={[{ label: TEXT.problems.retry, onClick: tryAgain }]} />;
  if (!config) return <div className="dt-skel dt-skel--card" aria-busy="true" />;
  if (config.review) {
    return (
      <Suspense fallback={<div className="dt-skel dt-skel--card" aria-busy="true" />}>
        <ReviewPanel config={page as ResourceConfig} by={related.by} period={record} onMessage={onMessage} onChange={onChange} />
      </Suspense>
    );
  }
  return <ResourcePage config={config} embedded onOpen={onOpen} hrefOf={hrefOf} onChange={onChange} />;
}

/** The related pages the user may look at, how many records of each refer to this one, and a way to count again. */
export function useRelated(related: RelatedConfig[] = [], id: string | undefined): { shown: RelatedConfig[]; counts: Record<string, number>; recount: () => void } {
  const { may } = useAccess();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [round, setRound] = useState(0);
  const shown = related.filter((r) => may(PAGES[r.page].service, 'list'));
  const asked = shown.map((r) => r.key).join();
  useEffect(() => {
    if (!id || !asked) return undefined;
    const request = new AbortController();
    for (const { key, page, by } of shown) {
      // a tab without a number is still a tab
      PAGES[page].service.list(referringTo(by, id, { limit: 1, fields: 'id' }), request.signal).then(({ total }) => setCounts((c) => ({ ...c, [key]: total })), () => {});
    }
    return () => request.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, id, round]);
  return { shown, counts, recount: useCallback(() => setRound((n) => n + 1), []) };
}
