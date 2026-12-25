import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Loader2, Trash2, Upload } from 'lucide-react';
import { NeuronButton } from 'neudela';
import Dialog from '../components/Dialog';
import { UnreadablePicture, shrinkPicture } from '../service/picture';
import { isWebAddress } from './address';
import { refusalOf } from './refusal';
import { lowerFirst } from './rules';
import { WORDS } from './text';
import type { FileConfig } from './types';
import './Resource.css';

const isPicture = (type: string) => type.startsWith('image/');
/** In the body of the page: in a cell, a dialog would take over how the text there looks. */
const onTop = (dialog: ReactNode) => createPortal(dialog, document.body);

/** Where a file is read from; the service gives a path of its own, or an address elsewhere. */
function sourceOf(address: string): string | null {
  if (!isWebAddress(address)) return null;
  return /^https?:/i.test(address) ? address : `${import.meta.env.VITE_API_BASE_URL ?? ''}${address}`;
}

/** A picture as a small preview that opens large, any other file as a link. */
export function FilePreview({ address, label, file, small = false }: Readonly<{ address: string; label: string; file: FileConfig; small?: boolean }>) {
  const [broken, setBroken] = useState<string>(); // the address that is no picture
  const [large, setLarge] = useState(false);
  const src = sourceOf(address);
  if (!src) return null;
  if (broken === src || !file.accept.some(isPicture)) {
    return (
      <a className="rs-file" href={src} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
        <FileText size={16} aria-hidden="true" />{WORDS.file.open(lowerFirst(label))}
      </a>
    );
  }
  return (
    // the row around it opens its record; a click in the dialog counts as one here
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <span onClick={(e) => e.stopPropagation()}>
      <button type="button" className={small ? 'rs-picture rs-picture--small' : 'rs-picture'} aria-label={WORDS.file.enlarge(lowerFirst(label))} onClick={() => setLarge(true)}>
        <img src={src} alt="" loading="lazy" onError={() => setBroken(src)} />
      </button>
      {onTop(
        <Dialog open={large} onClose={() => setLarge(false)} size="lg" className="rs-viewer" title={label}>
          <img className="rs-large" src={src} alt={label} />
        </Dialog>,
      )}
    </span>
  );
}

/** "JPG, PNG, PDF" */
const kindsOf = (accept: string[]) => accept.map((type) => type.replace(/^.*\//, '').replace('jpeg', 'jpg').toUpperCase()).join(', ');
const sizeOf = (kb: number) => (kb >= 1024 ? `${Math.round((kb / 1024) * 10) / 10} MB` : `${kb} KB`);

/** A file of a record; `onChange` puts another one in its place, or takes it away: only there when the user may. */
export default function FileValue({ address, label, file, onChange }: Readonly<{ address?: string; label: string; file: FileConfig; onChange?: (file: Blob | null) => Promise<void> }>) {
  const words = WORDS.file;
  const [doing, setDoing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const attempt = async (work: () => Promise<void>) => {
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(err instanceof UnreadablePicture ? words.unreadable : refusalOf(err).message);
    } finally {
      setDoing(null);
    }
  };
  const put = (chosen: File) => attempt(async () => {
    // a phone may give a kind of picture that is turned into an accepted one
    if (!file.accept.includes(chosen.type) && !(isPicture(chosen.type) && file.accept.some(isPicture))) {
      setProblem(words.wrongType(kindsOf(file.accept)));
      return;
    }
    setDoing(isPicture(chosen.type) ? words.preparing : words.sending);
    const sent = await shrinkPicture(chosen, file.accept);
    if (file.maxSizeKb && sent.size > file.maxSizeKb * 1024) {
      setProblem(words.tooLarge(sizeOf(file.maxSizeKb)));
      return;
    }
    setDoing(words.sending);
    await onChange!(sent);
  });
  const remove = () => {
    setAsking(false);
    setDoing(words.sending);
    void attempt(() => onChange!(null));
  };

  return (
    <div className="rs-filefield">
      {address ? <FilePreview address={address} label={label} file={file} /> : <span className="rs-note">{words.none}</span>}
      {onChange && (
        <div className="rs-filefield__actions">
          <input
            ref={input}
            type="file"
            hidden
            aria-label={label}
            accept={file.accept.join(',')}
            onChange={(e) => {
              const [chosen] = e.target.files ?? [];
              e.target.value = ''; // the same file can be chosen again
              if (chosen) void put(chosen);
            }}
          />
          <NeuronButton type="button" variant="secondary" size="sm" disabled={!!doing} leadingIcon={<Upload size={14} />} aria-label={`${address ? words.change : words.add}: ${label}`} onClick={() => input.current!.click()}>
            {address ? words.change : words.add}
          </NeuronButton>
          {address && (
            <NeuronButton type="button" variant="text" size="sm" disabled={!!doing} leadingIcon={<Trash2 size={14} />} aria-label={`${words.remove}: ${label}`} onClick={() => setAsking(true)}>{words.remove}</NeuronButton>
          )}
        </div>
      )}
      {doing && <p className="rs-note" role="status"><Loader2 className="rs-spin" size={14} aria-hidden="true" /> {doing}</p>}
      {problem && <p className="fm-error" role="alert">{problem}</p>}
      {onTop(
        <Dialog
          open={asking}
          onClose={() => setAsking(false)}
          variant="danger"
          size="md"
          icon={<Trash2 size={20} />}
          title={words.removeTitle(lowerFirst(label))}
          description={words.removeText}
          footer={(
            <div className="lab-modal-actions">
              <NeuronButton type="button" variant="secondary" onClick={() => setAsking(false)}>{WORDS.back}</NeuronButton>
              <NeuronButton type="button" variant="danger" onClick={remove}>{words.remove}</NeuronButton>
            </div>
          )}
        />,
      )}
    </div>
  );
}
