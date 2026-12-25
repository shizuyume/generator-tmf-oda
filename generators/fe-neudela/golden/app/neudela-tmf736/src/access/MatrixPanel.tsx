import { Fragment, useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { NeuronAlert, NeuronButton, NeuronCheckbox } from 'neudela';
import { refusalOf } from '../resource/refusal';
import { useUnsaved } from '../resource/useUnsaved';
import { useAccess } from '../service/access';
import { TEXT } from '../text';
import { changesIn, columnsOf, readMatrix, saveMatrix, stateOf, switched } from './matrix';
import type { Matrix, MatrixRow } from './matrix';
import { WORDS } from './text';
import './access.css';

const T = WORDS.matrix;
const rightName = (column: string) => T.rights[column] ?? column;

/** What a role may do: features in rows, what can be done with them in columns. */
export default function MatrixPanel({ roles, kept, id, onMessage }: Readonly<{
  /** The path of the roles in the service, and the collection that keeps what each may do. */
  roles: string;
  kept: string;
  id: string;
  onMessage: (message: string, severity?: 'success' | 'error') => void;
}>) {
  const { may } = useAccess();
  const [saved, setSaved] = useState<Matrix>();
  const [rows, setRows] = useState<MatrixRow[]>([]);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const show = useCallback((matrix: Matrix) => {
    // a feature without anything to allow has no screen yet
    const used = { ...matrix, rows: matrix.rows.filter((r) => r.offered.length || r.buttons.length) };
    setSaved(used);
    setRows(used.rows);
  }, []);
  const load = useCallback((signal?: AbortSignal) => {
    setProblem('');
    readMatrix(roles, id, signal).then(show, (err: unknown) => { if (!signal?.aborted) setProblem(refusalOf(err).message); });
  }, [roles, id, show]);
  useEffect(() => {
    const request = new AbortController();
    load(request.signal);
    return () => request.abort();
  }, [load]);

  const changes = saved ? changesIn(saved, rows) : 0;
  useUnsaved(changes > 0, 'tab');

  if (problem) return <NeuronAlert variant="danger" title={T.notLoaded} description={problem} actions={[{ label: TEXT.problems.retry, onClick: () => load() }]} />;
  if (!saved) return <div className="dt-skel dt-skel--card" aria-busy="true" />;

  const columns = columnsOf(rows);
  const locked = saved.own || !may({ path: kept }, 'update');
  const change = (i: number, on: boolean, what: { rights?: string[]; buttons?: string[] }) => setRows((all) => all.map((r, j) => (j === i ? switched(r, on, what) : r)));
  const save = async () => {
    setBusy(true);
    try {
      show(await saveMatrix(roles, id, saved, rows));
      onMessage(T.saved);
    } catch (err) {
      onMessage(refusalOf(err).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const box = (label: string, state: { checked: boolean; indeterminate?: boolean }, onChange: (on: boolean) => void, text?: ReactNode) => (
    <NeuronCheckbox size="md" {...state} disabled={locked || busy} aria-label={text ? undefined : label} label={text} onChange={onChange} />
  );
  const allIn = (r: MatrixRow) => [...r.offered.map((c) => !!r.rights[c]), ...r.buttons.map((b) => b.allowed)];

  return (
    <section className="dt-card ac-matrix" aria-label={T.caption(saved.role.name)}>
      {locked
        ? <NeuronAlert variant="info" size="sm" description={saved.own ? T.own : T.reading} />
        : <p className="ac-hint">{T.hint}</p>}
      <table className="ac-table">
        <caption className="dt-sr-only">{T.caption(saved.role.name)}</caption>
        <thead>
          <tr>
            <th scope="col">{T.feature}</th>
            {columns.map((c) => {
              const offering = rows.filter((r) => r.offered.includes(c));
              return (
                <th key={c} scope="col" className="ac-right">
                  {box(T.all(rightName(c)), stateOf(offering.map((r) => !!r.rights[c])), (on) => setRows((all) => all.map((r) => (r.offered.includes(c) ? switched(r, on, { rights: [c] }) : r))), rightName(c))}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <Fragment key={r.feature}>
              {r.group && r.group !== rows[i - 1]?.group && <tr className="ac-group"><th colSpan={columns.length + 1} scope="colgroup">{r.group}</th></tr>}
              <tr>
                <th scope="row">
                  {box(T.all(r.name), stateOf(allIn(r)), (on) => change(i, on, { rights: r.offered, buttons: r.buttons.map((b) => b.action) }), r.name)}
                </th>
                {columns.map((c) => (
                  <td key={c} className="ac-right" data-label={r.offered.includes(c) ? rightName(c) : undefined}>
                    {r.offered.includes(c) && box(T.cell(rightName(c), r.name), { checked: !!r.rights[c] }, (on) => change(i, on, { rights: [c] }))}
                  </td>
                ))}
              </tr>
              {r.buttons.length > 0 && (
                <tr className="ac-buttons">
                  <td colSpan={columns.length + 1}>
                    <div role="group" aria-label={`${T.buttons}: ${r.name}`}>
                      {r.buttons.map((b) => <Fragment key={b.action}>{box(b.label, { checked: b.allowed }, (on) => change(i, on, { buttons: [b.action] }), b.label)}</Fragment>)}
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      {!locked && (
        <div className={`ac-save ${changes ? 'ac-save--open' : ''}`} role="status">
          {changes > 0 && (
            <>
              <span>{T.changes(changes, saved.users)}</span>
              <NeuronButton variant="secondary" disabled={busy} onClick={() => setRows(saved.rows)}>{T.discard}</NeuronButton>
              <NeuronButton variant="primary" loading={busy} onClick={() => { void save(); }}>{T.save}</NeuronButton>
            </>
          )}
        </div>
      )}
    </section>
  );
}
