import { Link } from 'react-router';
import { CircleAlert, Clock3 } from 'lucide-react';
import { DetailCard } from '../../components/detail/DetailCard';
import { formatNumber } from '../../components/list-table/format';
import { useAccess } from '../../service/access';
import { Failed } from '../../pages/overview/HomeBlocks';
import { useAsked } from '../figures/ask';
import { useWork } from '../figures/work';
import { FLOW } from '../components';
import { PAGES } from '../../app/pages';
import { RUNS, runs, tasks } from './service';
import { W, runSentence, valueText, whenText } from './words';
import './runs.css';

// The blocks of the Overview about processes (tools/portalBlocks.mjs): what waits for the decision of whoever is signed
// in, the one due first at the top, and the processes they look after that wait for somebody to handle them. A block
// with nothing in it is not there; one whose part does not answer says so, and the others go on.

const H = W.home;
const runAt = (id: string) => `${PAGES[`${FLOW}.run`]?.path ?? '/run'}/${encodeURIComponent(id)}`;

export function TasksBlock({ title, limit = 3 }: Readonly<{ title?: string; limit?: number }>) {
  const { data, error, retry } = useAsked(`tasks ${limit}`, RUNS.path, (signal) => tasks.mine('open', { limit }, signal));
  useWork('tasks', data ? data.total > 0 : error ? true : undefined);
  if (!data && !error) return <div className="dt-skel dt-skel--card" aria-busy="true" />;
  if (data?.total === 0) return null;
  return (
    <DetailCard title={title ?? H.tasks} count={data && formatNumber(data.total)} flush actions={data && data.total > limit ? <Link className="dt-link" to="/task">{H.all(formatNumber(data.total))}</Link> : undefined}>
      {!data ? <Failed error={error!} retry={retry} /> : (
        <ul className="pr-home">
          {data.data.map((t) => {
            const money = t.show.find((s) => s.type === 'money');
            return (
              <li key={t.id} className="pr-home__row">
                <span className="pr-home__what"><strong>{t.title}</strong><span>{[t.about?.name, money && valueText(money)].filter(Boolean).join(' · ')}</span></span>
                {t.due && <span className={`pr-home__due${t.late ? ' pr-line__due--late' : ''}`}><Clock3 size={14} aria-hidden="true" />{whenText(t.due)}</span>}
                <Link className="pr-home__go" to={`/task/${encodeURIComponent(t.id)}`}>{H.look}</Link>
              </li>
            );
          })}
        </ul>
      )}
    </DetailCard>
  );
}

export function AttentionBlock({ title, limit = 3 }: Readonly<{ title?: string; limit?: number }>) {
  const { may } = useAccess();
  const readable = may(RUNS, 'read');
  const { data, error, retry } = useAsked(`attention ${limit} ${readable}`, RUNS.path, (signal) => (readable ? runs.list({ mine: 'true', status: 'attention', limit }, signal) : Promise.resolve({ data: [], total: 0, resultCount: 0 })));
  useWork('attention', data ? data.total > 0 : error ? true : undefined);
  if (!readable || data?.total === 0) return null;
  if (!data && !error) return <div className="dt-skel dt-skel--card" aria-busy="true" />;
  return (
    <DetailCard title={title ?? H.attention} count={data && formatNumber(data.total)} flush actions={data && data.total > limit ? <Link className="dt-link" to={`${PAGES[`${FLOW}.run`]?.path ?? '/run'}?is.status=attention`}>{H.all(formatNumber(data.total))}</Link> : undefined}>
      {!data ? <Failed error={error!} retry={retry} /> : (
        <ul className="pr-home">
          {data.data.map((r) => (
            <li key={r.number} className="pr-home__row">
              <span className="pr-home__what"><strong><CircleAlert size={14} aria-hidden="true" /> {r.about?.name ?? r.flow.title}</strong><span>{runSentence(r)}</span></span>
              {r.id && <Link className="pr-home__go" to={runAt(r.id)}>{H.handle}</Link>}
            </li>
          ))}
        </ul>
      )}
    </DetailCard>
  );
}
