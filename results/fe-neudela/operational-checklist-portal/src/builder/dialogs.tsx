import { useEffect, useRef } from 'react';
import { NeuronButton } from 'neudela';
import Dialog from '../components/Dialog';
import type { Definition, FieldType } from '../fill/engine';
import { differences } from './definition';
import type { Spot } from './definition';
import type { Asked } from './desk';
import { GROUPS, KIND_ICONS } from './kinds';
import { conditionAbout, titleOf } from './sentences';
import { WORDS } from './text';

/** What kind of question comes next. */
export function KindDialog({ onChoose, onClose }: Readonly<{ onChoose: (type: FieldType) => void; onClose: () => void }>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current!.querySelector('button')!.focus(), []);
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      className="fm-dialog bd-kinds"
      showCloseButton={false}
      title={WORDS.whichKind}
      description={WORDS.whichKindHelp}
      footer={<div className="lab-modal-actions"><NeuronButton variant="secondary" onClick={onClose}>{WORDS.cancel}</NeuronButton></div>}
    >
      <div ref={box} className="bd-kinds__groups">
        {GROUPS.map(({ key, kinds }) => (
          <section key={key} aria-label={WORDS.groups[key]}>
            <h3>{WORDS.groups[key]}</h3>
            <div className="bd-kinds__list">
              {kinds.map((type) => {
                const Icon = KIND_ICONS[type];
                const { name, hint } = WORDS.kinds[type];
                return (
                  <button key={type} type="button" className="bd-kinds__one" onClick={() => onChoose(type)}>
                    <Icon size={18} aria-hidden="true" />
                    <span><strong>{name}</strong><small>{hint}</small></span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

/** Conditions depend on what is about to be removed or moved. */
export function UsedDialog({ d, asked, onKeep }: Readonly<{ d: Definition; asked: Asked | null; onKeep: () => void }>) {
  const T = WORDS.used;
  return (
    <Dialog
      open={!!asked}
      onClose={onKeep}
      size="lg"
      className="bd-used"
      showCloseButton={false}
      title={asked && T.title(asked.lost.length)}
      description={asked && (asked.what === 'remove' ? T.remove(asked.name) : T.move)}
      footer={(
        <div className="lab-modal-actions">
          <NeuronButton variant="secondary" onClick={onKeep}>{T.keep}</NeuronButton>
          <NeuronButton variant="danger" onClick={asked?.go}>{asked?.what === 'move' ? T.moveAll : T.removeAll}</NeuronButton>
        </div>
      )}
    >
      <ul className="bd-list">{asked?.lost.map((c, i) => <li key={i}>{conditionAbout(d, c)}</li>)}</ul>
    </Dialog>
  );
}

/** Two people have changed the same form: how the versions differ, and which of them goes on. */
export function ConflictDialog({ mine, theirs, onSettle }: Readonly<{ mine: Definition; theirs: Definition; onSettle: (keep: 'mine' | 'theirs') => void }>) {
  const T = WORDS.conflict;
  const found = differences(mine, theirs);
  const list = (title: string, d: Definition, spots: Spot[], more: string[] = []) => spots.length + more.length > 0 && (
    <section>
      <h3>{title}</h3>
      <ul className="bd-list">{[...spots.map((s) => titleOf(d, s)), ...more].map((name, i) => <li key={i}>{name}</li>)}</ul>
    </section>
  );
  return (
    <Dialog
      open
      onClose={() => {}}
      closeOnBackdrop={false}
      closeOnEscape={false}
      showCloseButton={false}
      size="lg"
      className="bd-conflict"
      title={T.title}
      description={T.body}
      footer={(
        <div className="lab-modal-actions">
          <NeuronButton variant="secondary" onClick={() => onSettle('theirs')}>{T.keepTheirs}</NeuronButton>
          <NeuronButton variant="primary" onClick={() => onSettle('mine')}>{T.keepMine}</NeuronButton>
        </div>
      )}
    >
      <div className="bd-conflict__lists">
        {list(T.mine, mine, found.mine)}
        {list(T.theirs, theirs, found.theirs)}
        {list(T.both, theirs, found.both, found.order ? [T.order] : [])}
      </div>
    </Dialog>
  );
}
