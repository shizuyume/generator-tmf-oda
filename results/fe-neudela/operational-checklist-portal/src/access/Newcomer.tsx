import { useEffect, useId, useState } from 'react';
import { CircleCheck, CircleDashed } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { PAGES } from '../app/pages';
import { referringTo } from '../resource/related';
import type { ResourceConfig } from '../resource/types';
import { apiGet } from '../service/api';
import { useAccess } from '../service/access';
import { WORDS } from './text';
import './access.css';

const T = WORDS.newcomer;

/** What somebody has of what they need; absent = it is not known here. */
interface Has { role?: boolean; password?: boolean }

/**
 * What is still missing before somebody can use the app, on their page: a role, without which there is nothing to
 * see, and a password. Nothing at all once they have both, or cannot sign in on purpose.
 */
export default function Newcomer({ config, person, name, changes, onRole, onPassword }: Readonly<{
  config: ResourceConfig;
  person: Record<string, any>;
  name: string;
  /** Goes up when they may have got something. */
  changes: number;
  /** Gives them a role; absent = there is no place for it here. */
  onRole?: () => void;
  /** Gives them a password; absent = not by this user. */
  onPassword?: () => void;
}>) {
  const id = useId();
  const { may } = useAccess();
  const { grants, active, reset } = config.login!;
  const { service } = PAGES[grants.page];
  const { path } = config.service;
  const who = String(person.id);
  const signsIn = Object.entries(active).every(([attribute, value]) => person[attribute] === value);
  const [asksRole, asksPassword] = [may(service, 'list'), may(config.service, reset)];
  const [has, setHas] = useState<Has>({});
  useEffect(() => {
    if (!signsIn) return undefined;
    const request = new AbortController();
    const lasting = grants.until ? { filter: `$[?(@.${grants.until}==null || @.${grants.until}>'${new Date().toISOString()}')]` } : {};
    // without an answer nothing is said: it would only be a guess
    if (asksRole) service.list(referringTo(grants.by, who, { limit: 1, fields: 'id', ...lasting }), request.signal).then(({ total }) => setHas((h) => ({ ...h, role: total > 0 })), () => {});
    if (asksPassword) apiGet<{ set: boolean }>(`${path}/${encodeURIComponent(who)}/password`, undefined, request.signal).then(({ set }) => setHas((h) => ({ ...h, password: set })), () => {});
    return () => request.abort();
  }, [signsIn, asksRole, asksPassword, service, path, grants, who, changes]);

  const steps = [
    { key: 'role', done: has.role, act: may(service, 'create') ? onRole : undefined, ...T.role },
    { key: 'password', done: has.password, act: onPassword, ...T.password },
  ].filter((s) => s.done !== undefined);
  const left = steps.filter((s) => !s.done).length;
  // both at once, not one after the other
  const known = (!asksRole || has.role !== undefined) && (!asksPassword || has.password !== undefined);
  if (!signsIn || !known || left === 0) return null;
  return (
    <section className="dt-card ac-newcomer" aria-labelledby={id}>
      <h2 id={id}>{T.title(left, name)}</h2>
      <ul>
        {steps.map(({ key, done, act, label, missing, there, button }) => (
          <li key={key} className={done ? 'is-done' : undefined}>
            {done ? <CircleCheck size={20} aria-hidden="true" /> : <CircleDashed size={20} aria-hidden="true" />}
            <div><strong>{label}</strong><p>{done ? there : missing}</p></div>
            {!done && act && <NeuronButton type="button" variant="secondary" onClick={act}>{button}</NeuronButton>}
          </li>
        ))}
      </ul>
    </section>
  );
}
