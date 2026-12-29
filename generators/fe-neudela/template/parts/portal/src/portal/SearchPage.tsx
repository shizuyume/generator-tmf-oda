import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Search, X } from 'lucide-react';
import { NeuronInput } from 'neudela';
import { SEARCHED, SOURCES } from '../app/lookups';
import { PAGES } from '../app/pages';
import { DetailCard } from '../components/detail/DetailCard';
import { formatNumber } from '../components/list-table/format';
import PageTitle from '../components/PageTitle';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { evaluate } from '../resource/expr';
import { toAddress } from '../resource/address';
import { useAccess } from '../service/access';
import { getErrorMessage, isAborted } from '../service/api';
import { contains } from '../service/jsonpath';
import { TEXT } from '../text';
import { capital } from '../text/capital';
import { WORDS, listed } from './text';

/** Of each kind; the list of that kind has the rest. */
const SHOWN = 5;
const LEAST = 2;

interface Found { id: string; name: string; detail?: string }
type Answer = { total: number; records: Found[] } | { error: string };

/** One box for every kind of record the user may look at, each searched where it is kept. */
export default function SearchPage() {
  const { known, may } = useAccess();
  const [address, setAddress] = useSearchParams();
  const [typed, setTyped] = useState(address.get('q') ?? '');
  const query = useDebouncedValue(typed.trim());
  const [answers, setAnswers] = useState<{ query: string; by: Record<string, Answer> }>({ query: '', by: {} });
  const pages = SEARCHED.filter((key) => may(PAGES[key].service, 'list'));
  const asked = pages.join();

  useEffect(() => {
    if ((address.get('q') ?? '') !== query) setAddress(query ? { q: query } : {}, { replace: true });
    // only when the typing pauses
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    if (!known || query.length < LEAST) return undefined;
    const request = new AbortController();
    setAnswers({ query, by: {} });
    for (const key of asked.split(',').filter(Boolean)) {
      const { list, name, detail, fields, searched } = SOURCES[key];
      list({ offset: 0, limit: SHOWN, fields: fields.join(','), filter: `$[?(${searched.map((f) => contains(f, query)).join(' || ')})]` }, request.signal).then(
        ({ data, total }): Answer => ({ total, records: data.map((r) => ({ id: String(r.id), name: String(evaluate(name, r) ?? ''), detail: detail && String(evaluate(detail, r) ?? '') })) }),
        (err: unknown): Answer | null => (isAborted(err) ? null : { error: getErrorMessage(err) }),
      ).then((answer) => { if (answer && !request.signal.aborted) setAnswers((a) => ({ query, by: { ...a.by, [key]: answer } })); });
    }
    return () => request.abort();
  }, [known, query, asked]);

  const ready = query.length >= LEAST && answers.query === query;
  const settled = ready && pages.every((key) => answers.by[key]);
  const found = pages.filter((key) => { const a = answers.by[key]; return a && 'total' in a && a.total > 0; });
  const failed = pages.filter((key) => { const a = answers.by[key]; return a && 'error' in a; });
  return (
    <div className="lab-page">
      <header className="lab-page__header"><PageTitle className="lab-page__title">{WORDS.search.title}</PageTitle></header>
      <search className="po-search">
        <NeuronInput
          autoFocus
          enterKeyHint="search"
          aria-label={WORDS.search.label}
          placeholder={WORDS.search.label}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          leadingIcon={<Search size={18} />}
          trailingIcon={typed ? <button type="button" className="lt-toolbar__clear" aria-label={TEXT.list.clearSearch} onClick={() => setTyped('')}><X size={16} /></button> : undefined}
        />
      </search>
      <p className="dt-sr-only" role="status">{settled ? (found.length ? WORDS.search.found(found.length) : WORDS.search.nothing(query)) : ''}</p>
      {query.length < LEAST && <p className="lab-muted">{typed ? WORDS.search.short : WORDS.search.hint(listed(pages.map((key) => PAGES[key].noun[1])))}</p>}
      {ready && !settled && found.length === 0 && <div className="dt-skel dt-skel--card" aria-busy="true" />}
      {settled && found.length === 0 && failed.length === 0 && (
        <div className="dt-card po-empty">
          <p className="po-empty__title">{WORDS.search.nothing(query)}</p>
          <p className="lab-muted">{WORDS.search.nothingHint}</p>
        </div>
      )}
      <div className="po-found" hidden={!ready}>
        {found.map((key) => {
          const { total, records } = answers.by[key] as Extract<Answer, { total: number }>;
          const page = PAGES[key];
          return (
            <DetailCard
              key={key}
              title={page.label}
              count={formatNumber(total)}
              flush
              actions={total > SHOWN ? <Link className="dt-link" to={`${page.path}${toAddress({ list: { search: query } })}`}>{WORDS.search.all(formatNumber(total))}</Link> : undefined}
            >
              <ul className="hm-records">
                {records.map((r) => (
                  <li key={r.id}>
                    <Link className="hm-record" to={`${page.path}${toAddress({ id: r.id, list: {} })}`}>
                      <span className="hm-record__title">{r.name || capital(page.noun[0])}</span>
                      {r.detail && <span className="hm-record__time">{r.detail}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </DetailCard>
          );
        })}
      </div>
      {ready && failed.map((key) => <p key={key} className="lab-muted">{WORDS.search.failed(PAGES[key].label)}</p>)}
    </div>
  );
}
