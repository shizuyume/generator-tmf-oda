import { useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Camera, FileText, FolderOpen, Images, Loader2, RotateCw, X } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { useMediaQuery } from '../hooks/useMediaQuery';
import Ask from './Ask';
import { failure } from './around';
import type { Upload, Uploads } from './around';
import { filesNeeded } from './engine';
import type { FormField } from './engine';
import { isPicture, kindsSaid, sizeSaid } from './said';
import type { FillFile } from './types';
import Viewer, { Picture, sourceOf } from './Viewer';
import { WORDS } from './text';
import './fill.css';

const T = WORDS.files;

interface ChooseProps { accept: string[]; camera?: boolean; icon: ReactNode; label: string; of: string; onFiles: (files: File[]) => void }

/** A button that opens the camera, or the photos and files there are. */
function Choose({ accept, camera = false, icon, label, of, onFiles }: Readonly<ChooseProps>) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        aria-label={`${label}: ${of}`}
        accept={accept.join(',')}
        {...(camera ? { capture: 'environment' as const } : { multiple: true })}
        onChange={(e) => {
          const files = [...e.target.files ?? []];
          e.target.value = ''; // the same one can be chosen again
          if (files.length > 0) onFiles(files);
        }}
      />
      <NeuronButton type="button" variant="secondary" size="xl" leadingIcon={icon} aria-label={`${label}: ${of}`} onClick={() => input.current!.click()}>{label}</NeuronButton>
    </>
  );
}

/** A file on its way: over its picture, or on a line of its own when it did not arrive. */
function OnItsWay({ upload: { name, preview, state, share } }: Readonly<{ upload: Upload }>) {
  const said = state === 'waiting' ? T.waiting : state === 'preparing' ? T.preparing : share === undefined ? T.sending : T.share(Math.round(share * 100));
  return (
    <li className="fi-thumb is-sending" aria-label={`${name}: ${said}`}>
      {preview ? <img src={preview} alt="" /> : <FileText size={28} aria-hidden="true" />}
      <span className="fi-thumb__state" aria-hidden="true">
        {state === 'waiting' ? null : <Loader2 className="fi-spin" size={20} />}
        {said}
      </span>
      {share !== undefined && <span className="fi-thumb__bar" aria-hidden="true"><span style={{ width: `${share * 100}%` }} /></span>}
    </li>
  );
}

function NotSent({ upload: { key, name, preview, why, final }, uploads }: Readonly<{ upload: Upload; uploads: Uploads }>) {
  const [seen, setSeen] = useState(!!preview);
  return (
    <li className="fi-failed">
      {seen ? <img src={preview!} alt="" onError={() => setSeen(false)} /> : <FileText size={24} aria-hidden="true" />}
      <p role="alert"><strong>{name}</strong> {why}</p>
      <span className="fi-failed__actions">
        {!final && <NeuronButton type="button" variant="secondary" leadingIcon={<RotateCw size={16} />} aria-label={`${T.retry}: ${name}`} onClick={() => uploads.retry(key)}>{T.retry}</NeuronButton>}
        <NeuronButton type="button" variant={final ? 'secondary' : 'text'} aria-label={`${T.discard}: ${name}`} onClick={() => uploads.drop(key)}>{T.discard}</NeuronButton>
      </span>
    </li>
  );
}

interface Props {
  field: FormField;
  required: boolean;
  accept: string[];
  files: FillFile[];
  uploads: Uploads;
  /** What is wrong, in words. */
  error?: string;
  onRemove: (id: string) => Promise<void>;
}

/** The photos or files of a question. Each is on its own: one that is refused leaves the others alone. */
export default function Files({ field, required, accept, files, uploads, error, onRemove }: Readonly<Props>) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [asked, setAsked] = useState<FillFile | null>(null);
  const [removing, setRemoving] = useState(false);
  const [notice, setNotice] = useState<string>();
  // a computer has no camera to hold in front of something
  const inHand = useMediaQuery('(pointer: coarse)');

  const { code, label, maxFiles, maxFileSizeKb } = field;
  const photos = field.type === 'photo_upload';
  const own = uploads.list.filter((u) => u.code === code);
  const [failed, going] = [own.filter((u) => u.state === 'failed'), own.filter((u) => u.state !== 'failed')];
  const room = maxFiles ? Math.max(0, maxFiles - files.length - own.length) : Infinity;
  const least = filesNeeded(field, required);
  // where none at all is fine too, "at least 1" says nothing
  const count = [(photos ? T.photos : T.files)(files.length), least > (required ? 0 : 1) && T.min(least), maxFiles && T.max(maxFiles)].filter(Boolean).join(', ');
  const pictures = files.filter((f) => isPicture(f.type));
  const others = files.filter((f) => !isPicture(f.type));

  const add = (chosen: File[]) => {
    // a phone may give a kind of photo that is turned into an accepted one
    const wanted = chosen.filter((f) => accept.length === 0 || accept.includes(f.type) || (isPicture(f.type) && accept.some(isPicture)));
    const taken = wanted.slice(0, room);
    setNotice([
      wanted.length < chosen.length && T.wrongKind(kindsSaid(accept)),
      taken.length < wanted.length && T.leftOut(taken.length, maxFiles!),
    ].filter(Boolean).join(' '));
    if (taken.length > 0) uploads.add(code, taken, { accept, maxKb: maxFileSizeKb });
  };
  const remove = async () => {
    setRemoving(true);
    try {
      await onRemove(asked!.id);
      setNotice(undefined);
    } catch (err) {
      setNotice(failure(err).why);
    }
    setRemoving(false);
    setAsked(null);
    // its button is gone with it
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('button')?.focus());
  };

  return (
    <div ref={box} className="fi-files" role="group" aria-labelledby={`${id}-label`} aria-describedby={[`${id}-count`, field.content && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ')}>
      <span id={`${id}-label`} className="neuron-label">{label}{required && <span className="neuron-label__required"> *</span>}</span>
      {field.content && <p id={`${id}-help`} className="fi-help">{field.content}</p>}
      {(pictures.length > 0 || going.length > 0) && (
        <ul className="fi-thumbs">
          {pictures.map((f, i) => (
            <li key={f.id} className="fi-thumb">
              <button type="button" className="fi-thumb__open" aria-label={T.open(f.name, i + 1, pictures.length)} onClick={() => setOpen(f.id)}><Picture url={f.url} alt="" /></button>
              <button type="button" className="fi-thumb__remove" aria-label={T.remove(f.name)} onClick={() => setAsked(f)}><X size={16} strokeWidth={2.5} aria-hidden="true" /></button>
            </li>
          ))}
          {going.map((u) => <OnItsWay key={u.key} upload={u} />)}
        </ul>
      )}
      {others.length > 0 && (
        <ul className="fi-docs">
          {others.map((f) => (
            <li key={f.id}>
              <a href={sourceOf(f.url)} target="_blank" rel="noreferrer"><FileText size={20} aria-hidden="true" /><span>{f.name}</span><small>{sizeSaid(f.size)}</small></a>
              <button type="button" className="fi-round" aria-label={T.remove(f.name)} onClick={() => setAsked(f)}><X size={18} aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      )}
      <p id={`${id}-count`} className="fi-files__count" role="status">{count}</p>
      {room > 0 && (
        <div className="fi-files__add">
          {photos && inHand && <Choose camera accept={accept} icon={<Camera size={20} />} label={T.take} of={label} onFiles={add} />}
          <Choose accept={accept} icon={photos ? <Images size={20} /> : <FolderOpen size={20} />} label={photos ? T.choosePhotos : T.chooseFiles} of={label} onFiles={add} />
        </div>
      )}
      {notice && <p className="fi-files__notice" role="alert">{notice}</p>}
      {failed.length > 0 && <ul className="fi-files__failed">{failed.map((u) => <NotSent key={u.key} upload={u} uploads={uploads} />)}</ul>}
      {error && <span id={`${id}-error`} className="neuron-helper-text neuron-helper-text--error">{error}</span>}

      <Viewer shots={pictures.map((f) => ({ ...f, label }))} open={open} onClose={() => setOpen(null)} />
      <Ask
        open={!!asked}
        title={photos ? T.removePhoto : T.removeFile}
        body={T.removeText}
        go={T.removeGo}
        danger
        busy={removing}
        onGo={() => void remove()}
        onClose={() => setAsked(null)}
      />
    </div>
  );
}
