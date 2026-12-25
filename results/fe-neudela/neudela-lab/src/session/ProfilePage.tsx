import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { NeuronAvatar, NeuronButton } from 'neudela';
import PageTitle from '../components/PageTitle';
import { Toast, useToast } from '../components/Toast';
import { formatDateTime } from '../components/list-table/format';
import { askAccess, useAccess } from '../service/access';
import { apiGet, apiSend, getErrorMessage } from '../service/api';
import PasswordForm from './PasswordForm';
import { WORDS } from './text';

const T = WORDS.profile;
/** Pixels of the picture of a person, which is a square. */
const SIDE = 256;

interface Me { grants: { role: string; place?: string; from?: string; until?: string }[] }

/** The middle of a picture as a square, the right way up. */
async function square(file: Blob): Promise<Blob> {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const from = Math.min(picture.width, picture.height);
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE;
  const paper = canvas.getContext('2d')!;
  paper.fillStyle = '#fff'; // a JPEG has no transparency
  paper.fillRect(0, 0, SIDE, SIDE);
  paper.drawImage(picture, (picture.width - from) / 2, (picture.height - from) / 2, from, from, 0, 0, SIDE, SIDE);
  picture.close();
  return new Promise((resolve, reject) => { canvas.toBlob((b) => (b ? resolve(b) : reject(new Error())), 'image/jpeg', 0.9); });
}

/** Oneself: the picture, the roles with where they apply, and the password. */
export default function ProfilePage() {
  const { access, name = '' } = useAccess();
  const { toast, showToast, closeToast } = useToast();
  const [me, setMe] = useState<Me>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const user = access?.user;

  useEffect(() => {
    const request = new AbortController();
    apiGet<Me>('/me', undefined, request.signal).then(setMe).catch((err: unknown) => { if (!request.signal.aborted) showToast(getErrorMessage(err), 'error'); });
    return () => request.abort();
  }, [showToast]);

  const change = async (act: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await act();
      await askAccess(); // the picture at the top
      showToast(done);
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be chosen again
    if (!file) return;
    let picture: Blob;
    try {
      picture = await square(file);
    } catch {
      showToast(T.unreadable, 'error');
      return;
    }
    await change(() => apiSend('PUT', '/me/photo', picture), T.photoSaved);
  };

  return (
    <div className="lab-page">
      <header className="lab-page__header"><PageTitle className="lab-page__title">{T.title}</PageTitle></header>
      <div className="ss-profile">
        <section className="dt-card ss-profile__card" aria-labelledby="ss-about">
          <h2 id="ss-about" className="dt-card__title">{T.about}</h2>
          <div className="ss-photo">
            <NeuronAvatar size="2xl" src={user?.photo} name={name} alt="" />
            <div className="ss-photo__actions">
              <input ref={input} type="file" accept="image/jpeg,image/png" className="ss-hidden" aria-label={user?.photo ? T.change : T.choose} tabIndex={-1} onChange={(e) => { void choose(e); }} />
              <NeuronButton variant="secondary" size="sm" loading={busy} onClick={() => input.current!.click()}>{user?.photo ? T.change : T.choose}</NeuronButton>
              {user?.photo && <NeuronButton variant="text" size="sm" disabled={busy} onClick={() => { void change(() => apiSend('DELETE', '/me/photo'), T.photoRemoved); }}>{T.remove}</NeuronButton>}
            </div>
          </div>
          <dl className="ss-facts">
            <div><dt>{T.name}</dt><dd>{name}</dd></div>
            <div><dt>{T.login}</dt><dd>{user?.login}</dd></div>
          </dl>
        </section>
        <section className="dt-card ss-profile__card" aria-labelledby="ss-roles">
          <h2 id="ss-roles" className="dt-card__title">{T.roles}</h2>
          {me && me.grants.length === 0 && <p className="lab-muted">{T.noRoles}</p>}
          <ul className="ss-grants" aria-busy={!me}>
            {me?.grants.map((g, i) => (
              <li key={`${g.role} ${g.place} ${i}`}>
                <strong>{g.role}</strong>
                {g.place && <span>{T.place}: {g.place}</span>}
                <span>{T.until}: {g.until ? formatDateTime(g.until) : T.noEnd}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="dt-card ss-profile__card" aria-labelledby="ss-password">
          <h2 id="ss-password" className="dt-card__title">{T.password}</h2>
          <PasswordForm onSaved={() => showToast(WORDS.password.saved)} />
        </section>
      </div>
      <Toast toast={toast} onClose={closeToast} />
    </div>
  );
}
