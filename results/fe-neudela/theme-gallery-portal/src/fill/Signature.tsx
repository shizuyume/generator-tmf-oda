import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { Check, Eraser, PenLine } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { failure } from './around';
import type { Stroke } from './around';
import type { FormField } from './engine';
import Moment from './Moment';
import type { FillFile } from './types';
import { Picture } from './Viewer';
import { WORDS } from './text';
import './fill.css';

const T = WORDS.signature;

/** Dark on white in a dark app too: it is printed, and looked at elsewhere. */
const [INK, PAPER] = ['#101828', '#ffffff'];
const PEN = 2.6;
/** A tap or a slip of the finger is no signature: together the lines have to be this long. */
const LEAST = 60;
/** Around the signature, in the picture that is kept. */
const MARGIN = 16;

const lengthOf = (strokes: Stroke[]) => strokes.reduce((sum, { points }) => sum + points.slice(1).reduce((n, [x, y], i) => n + Math.hypot(x - points[i][0], y - points[i][1]), 0), 0);

/** Where a line goes in a box of another size: as large as fits, in the middle. */
function placed({ width, height, points }: Stroke, box: { width: number; height: number }): [number, number][] {
  const scale = Math.min(box.width / width, box.height / height);
  const [left, top] = [(box.width - width * scale) / 2, (box.height - height * scale) / 2];
  return points.map(([x, y]) => [left + x * scale, top + y * scale]);
}

function draw(pen: CanvasRenderingContext2D, lines: [number, number][][]) {
  Object.assign(pen, { lineWidth: PEN, lineCap: 'round', lineJoin: 'round', strokeStyle: INK });
  for (const line of lines) {
    const [first] = line;
    pen.beginPath();
    pen.moveTo(...first);
    // through the middle between two points, so that no corners are seen
    for (const [i, [x, y]] of line.entries()) {
      const [nextX, nextY] = line[i + 1] ?? [x, y];
      pen.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
    }
    pen.lineTo(...line.at(-1)!);
    pen.stroke();
  }
}

/** The signature as a picture, cut to what was drawn. */
function pictureOf(strokes: Stroke[]): Promise<Blob> {
  const box = strokes.at(-1)!;
  const lines = strokes.map((x) => placed(x, box));
  const [xs, ys] = [lines.flat().map(([x]) => x), lines.flat().map(([, y]) => y)];
  const [left, top] = [Math.min(...xs) - MARGIN, Math.min(...ys) - MARGIN];
  const [width, height] = [Math.max(...xs) - left + MARGIN, Math.max(...ys) - top + MARGIN];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [Math.round(width * 2), Math.round(height * 2)];
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = PAPER;
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.scale(2, 2);
  pen.translate(-left, -top);
  draw(pen, lines);
  return new Promise((resolve, reject) => { canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(WORDS.files.notSent))), 'image/png'); });
}

/** A signature that has been given: with whose it is, and since when. */
export function Signed({ file: { url, by, at } }: Readonly<{ file: FillFile }>) {
  return (
    <figure className="fi-signed">
      <Picture className="fi-signed__picture" url={url} alt={by ? T.of(by) : ''} />
      <figcaption>{by}{by && at && ' · '}{at && <Moment at={at} />}</figcaption>
    </figure>
  );
}

interface Props {
  field: FormField;
  required: boolean;
  file?: FillFile;
  /** What has been drawn and not been used yet; it outlives this box. */
  drawings: Map<string, Stroke[]>;
  error?: string;
  onUse: (picture: Blob) => Promise<void>;
}

/** A box to sign in, as wide as the screen. Drawing in it does not move the page, and turning the phone does not take the lines away. */
export default function Signature({ field: { code, label, content }, required, file, drawings, error, onUse }: Readonly<Props>) {
  const id = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>(drawings.get(code) ?? []);
  const [length, setLength] = useState(() => lengthOf(strokes.current));
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const signing = !file || again || length > 0;

  const paint = useCallback(() => {
    const paper = canvas.current;
    if (!paper) return;
    const box = { width: paper.clientWidth, height: paper.clientHeight };
    const sharp = window.devicePixelRatio || 1;
    [paper.width, paper.height] = [Math.round(box.width * sharp), Math.round(box.height * sharp)];
    const pen = paper.getContext('2d')!;
    pen.scale(sharp, sharp);
    draw(pen, strokes.current.map((x) => placed(x, box)));
  }, []);
  useEffect(() => {
    if (!signing) return undefined;
    const paper = canvas.current!;
    const watch = new ResizeObserver(paint);
    watch.observe(paper);
    // to the browser a quick last stroke is a swipe, and it takes the tap after that, on the button, for the end of it
    const own = (e: TouchEvent) => e.preventDefault();
    paper.addEventListener('touchstart', own, { passive: false });
    return () => {
      watch.disconnect();
      paper.removeEventListener('touchstart', own);
    };
  }, [signing, paint]);

  const changed = () => {
    if (strokes.current.length > 0) drawings.set(code, strokes.current);
    else drawings.delete(code);
    setLength(lengthOf(strokes.current));
  };
  const pointIn = ({ currentTarget, clientX, clientY }: { currentTarget: HTMLCanvasElement; clientX: number; clientY: number }): [number, number] => {
    const { left, top } = currentTarget.getBoundingClientRect();
    return [clientX - left, clientY - top];
  };
  const begin = (e: PointerEvent<HTMLCanvasElement>) => {
    if (busy || !e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    strokes.current = [...strokes.current, { width: e.currentTarget.clientWidth, height: e.currentTarget.clientHeight, points: [pointIn(e)] }];
    setProblem(undefined);
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!e.isPrimary || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const { currentTarget } = e;
    const steps = e.nativeEvent.getCoalescedEvents?.() ?? [];
    strokes.current.at(-1)!.points.push(...(steps.length > 0 ? steps : [e.nativeEvent]).map(({ clientX, clientY }) => pointIn({ currentTarget, clientX, clientY })));
    paint();
  };
  const clear = () => {
    strokes.current = [];
    changed();
    paint();
  };
  const use = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await onUse(await pictureOf(strokes.current));
      strokes.current = [];
      changed();
      setAgain(false);
    } catch (err) {
      setProblem(failure(err).why);
    }
    setBusy(false);
  };

  // what is under the box keeps its height while somebody draws: the box must not move between two strokes
  const wrong = problem ?? error;
  const ready = length >= LEAST;
  return (
    <div className="fi-sign" role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className="neuron-label">{label}{required && <span className="neuron-label__required"> *</span>}</span>
      {content && <p className="fi-help">{content}</p>}
      {signing ? (
        <>
          <canvas
            ref={canvas}
            className={wrong ? 'fi-sign__paper is-wrong' : 'fi-sign__paper'}
            // for whoever comes here with the keyboard: it says what is needed
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            role="img"
            aria-label={T.area(label)}
            aria-describedby={`${id}-hint`}
            onPointerDown={begin}
            onPointerMove={move}
            onPointerUp={changed}
            onPointerCancel={changed}
          />
          <p id={`${id}-hint`} className="fi-help">{T.hint}</p>
          <div className="fi-sign__actions">
            {file && length === 0
              ? <NeuronButton type="button" variant="secondary" size="xl" onClick={() => setAgain(false)}>{T.keep}</NeuronButton>
              : <NeuronButton type="button" variant="secondary" size="xl" disabled={busy || length === 0} leadingIcon={<Eraser size={18} />} onClick={clear}>{T.clear}</NeuronButton>}
            <NeuronButton type="button" variant="primary" size="xl" disabled={!ready} loading={busy} leadingIcon={<Check size={18} />} onClick={() => void use()}>{busy ? T.saving : T.use}</NeuronButton>
          </div>
        </>
      ) : (
        <>
          <Signed file={file!} />
          <NeuronButton type="button" variant="secondary" size="xl" leadingIcon={<PenLine size={18} />} aria-label={`${T.again}: ${label}`} onClick={() => setAgain(true)}>{T.again}</NeuronButton>
        </>
      )}
      {wrong && <span className="neuron-helper-text neuron-helper-text--error" role={problem ? 'alert' : undefined}>{wrong}</span>}
    </div>
  );
}
