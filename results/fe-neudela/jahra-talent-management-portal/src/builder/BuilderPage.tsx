import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Pencil } from 'lucide-react';
import { NeuronAlert, NeuronButton } from 'neudela';
import StatusBadge from '../components/StatusBadge';
import type { ToastSeverity } from '../components/Toast';
import DetailHeader from '../components/detail/DetailHeader';
import { checkDefinition } from '../fill/engine';
import type { Definition, FormProblem } from '../fill/engine';
import { useMediaQuery } from '../hooks/useMediaQuery';
import ResourceFormDialog from '../resource/ResourceFormDialog';
import { at } from '../resource/expr';
import { attributeName, recordName, valueNames } from '../resource/names';
import { usePlace } from '../resource/place';
import { offered, screenOf } from '../resource/steps';
import type { ResourceConfig } from '../resource/types';
import { useRecord } from '../resource/useRecord';
import { useAnswer, useSteps } from '../resource/useSteps';
import { useUnsaved } from '../resource/useUnsaved';
import { problemOf } from '../service/problem';
import { TEXT } from '../text';
import Bar from './Bar';
import Canvas from './Canvas';
import Outline from './Outline';
import Publish from './Publish';
import Settings from './Settings';
import TryForm from './TryForm';
import { faultsOf, read, repaired, spoken, withoutBlanks } from './definition';
import type { Position } from './definition';
import { useDesk, useInSight, useStepKeys } from './desk';
import { ConflictDialog, KindDialog, UsedDialog } from './dialogs';
import { useKeeping } from './keeping';
import { inWords } from './sentences';
import type { Found } from './sentences';
import { Gone, Repair } from './signs';
import { WORDS } from './text';
import './builder.css';

type Rec = Record<string, any>;

export interface BuilderPageProps {
  config: ResourceConfig;
  id: string;
  onClose: () => void;
  onMessage: (message: string, severity?: ToastSeverity) => void;
}

/** A form is put together: its sections, the questions in them, and when each is shown. */
export default function BuilderPage({ config, id, onClose, onMessage }: Readonly<BuilderPageProps>) {
  const { record, error, reload, retry } = useRecord(config.service, id);
  if (record) {
    // another status makes another screen of it
    return <Builder key={String(at(record, config.builder!.draft.field))} config={config} record={record} reload={reload} onClose={onClose} onMessage={onMessage} />;
  }
  if (!error) {
    return (
      <div className="lab-page" aria-busy="true">
        <span className="dt-sr-only" role="status">{TEXT.page.loading}</span>
        <div className="dt-header"><div className="dt-skel dt-skel--crumb" /><div className="dt-skel dt-skel--title" /></div>
        <div className="dt-skel dt-skel--card" />
        <div className="dt-skel dt-skel--card" />
      </div>
    );
  }
  const { message, canRetry } = problemOf(error);
  return (
    <div className="lab-page">
      <NeuronAlert
        variant="danger"
        title={TEXT.problems.notLoaded(TEXT.problems.this(config.list.card.noun[0]))}
        description={message}
        actions={[...(canRetry ? [{ label: TEXT.problems.retry, onClick: retry }] : []), { label: TEXT.form.back, onClick: onClose }]}
      />
    </div>
  );
}

function Builder({ config, record: opened, reload, onClose, onMessage }: Readonly<Omit<BuilderPageProps, 'id'> & { record: Rec; reload: () => Promise<void> }>) {
  const { service, detail } = config;
  const builder = config.builder!;
  const { place, go, up, name, hrefOf, listHref, question } = usePlace();
  const root = useRef<HTMLDivElement>(null);
  const answer = useAnswer(config, opened);
  const phone = useMediaQuery('(max-width: 767px)');
  /** The user may change it, as far as the form itself is concerned. */
  const open = screenOf(config, opened, { answer })?.purpose === 'work';
  const editable = open && !phone;

  const [start] = useState(() => read(opened, builder.lists));
  const settle = useRef<(code: string) => void>(() => {});
  const { desk, undo, redo, restart, asked, leaveIt, gone, forget, said } = useDesk({ start, fixed: !editable, root, settle: (code) => settle.current(code) });
  const { definition } = desk;
  /** As it will be: without the lines nobody has written on. */
  const clean = useMemo(() => withoutBlanks(definition), [definition]);
  const keeping = useKeeping(service, builder, opened, definition, open);
  settle.current = (code) => keeping.settle(code);
  const { state, record } = keeping;
  const id = String(record.id);
  const title = recordName(config, record);
  const trying = place.tab === 'try';
  useInSight(root, desk, trying);
  useStepKeys(root, editable ? undo : undefined, editable ? redo : undefined);
  useEffect(() => {
    name?.(`${open ? WORDS.build : WORDS.view}: ${title}`);
    return () => name?.(undefined);
  }, [name, open, title]);

  // the last change may still be on its way when somebody leaves: then there is nothing to ask
  useUnsaved(open && keeping.dirty);
  useEffect(() => {
    if (question && open) void keeping.flush().then((kept) => { if (kept) question.leave(); });
  }, [question, open, keeping]);
  const leave = async (then: () => void) => {
    if (open) await keeping.flush();
    then();
  };

  // the form is no longer what it was opened as: published by somebody else, or gone
  const over = state.kind === 'refused' && state.stale ? state.message : null;
  useEffect(() => {
    if (over === null) return;
    onMessage(over, 'error');
    void reload();
  }, [over, onMessage, reload]);

  // ── what is wrong ──

  const broken = useMemo(() => faultsOf(definition), [definition]);
  const mended = useMemo(() => (broken ? repaired(definition, WORDS.lostSection) : definition), [broken, definition]);
  /** What the service found when it was asked to publish the form, until something is changed. */
  const [refused, setRefused] = useState<{ about: Definition; problems: FormProblem[] } | null>(null);
  const labelOf = (attribute: string) => {
    const field = config.form?.fields.find((f) => f.name === attribute);
    return field && 'label' in field ? field.label : attributeName(config, attribute) ?? attribute;
  };
  const problems = refused?.about === definition ? refused.problems : checkDefinition(clean, Object.fromEntries(builder.needs.map((n) => [n, record[n]?.id ?? record[n]])));
  const faults = open && !broken ? problems.map((p) => inWords(clean, p, labelOf)) : [];

  // ── what can be done ──

  /** A question is about to be added, at this place or after what is picked. */
  const [adding, setAdding] = useState<{ at?: Position }>();
  const [outlined, setOutlined] = useState(false);
  const [editing, setEditing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const steps = useSteps({ config, onMessage, onChanged: reload, onCopy: (made) => go({ id: made, form: 'build' }) });
  const publish = editable ? config.actions?.find((a) => a.name === 'publish') : undefined;
  const again = open ? undefined : offered(config, opened, answer).find((a) => a.copy);
  /** What is asked for around the form is about what the service has. */
  const onceKept = (then: () => void) => { void keeping.flush().then((kept) => { if (kept) then(); }); };
  const goTo = ({ attribute, spot, part = 'name' }: Found) => {
    if (attribute) onceKept(() => setEditing(true));
    else if (spot) desk.pick(spot, { part });
    else setAdding({});
  };

  // ── on screen ──

  if (trying && !broken) return <TryForm name={title} definition={clean} onBack={up} />;

  const status = String(at(record, builder.draft.field) ?? '');
  const statusName = config.layout?.statusLabels?.[status] ?? valueNames(config, builder.draft.field, [status])[0];
  const notice = open ? (phone ? WORDS.fixed.phone : null) : status === builder.draft.value ? WORDS.fixed.right : WORDS.fixed.status(statusName);
  // until it is repaired one sees what it will be
  const shown = broken ? { ...desk, definition: mended, fixed: true, picked: null } : desk;

  return (
    <>
      <div ref={root} className="lab-page bd-page" onBlur={(e) => { if (open && !e.currentTarget.contains(e.relatedTarget)) void keeping.flush(); }}>
        <DetailHeader
          breadcrumbs={[
            { label: detail?.breadcrumbRoot ?? config.list.title, href: listHref, onClick: () => { void leave(() => go({})); } },
            { label: title, href: hrefOf?.(id), onClick: () => { void leave(onClose); } },
            { label: open ? WORDS.build : WORDS.view },
          ]}
          title={title}
          badges={<StatusBadge status={status} label={statusName} />}
          actions={(
            <>
              <NeuronButton variant="secondary" leadingIcon={<ArrowLeft size={16} />} onClick={() => { void leave(onClose); }}>{TEXT.form.back}</NeuronButton>
              {editable && <NeuronButton variant="secondary" leadingIcon={<Pencil size={16} />} onClick={() => onceKept(() => setEditing(true))}>{WORDS.settings.record}</NeuronButton>}
            </>
          )}
        />
        {!broken && (
          <Bar
            d={clean}
            outline={phone ? undefined : { open: outlined, toggle: () => setOutlined(!outlined) }}
            keeping={editable ? keeping : undefined}
            faults={faults}
            told={refused}
            undo={undo}
            redo={redo}
            onFault={goTo}
            onTry={() => go({ id, form: 'build', tab: 'try' })}
            step={publish ?? again}
            onStep={() => (publish ? onceKept(() => setPublishing(true)) : steps.start(again!, opened))}
          />
        )}
        {notice && <NeuronAlert variant="info" role="note" description={notice} />}
        {broken && <Repair d={definition} faults={broken} onRepair={editable ? () => restart(mended, WORDS.broken.done) : undefined} />}

        <div className="bd-desk">
          {!phone && <Outline desk={shown} faults={faults} open={outlined} onAdd={() => setAdding({})} onClose={() => setOutlined(false)} />}
          <Canvas desk={shown} faults={faults} onAdd={(to) => setAdding({ at: to })} />
          {!phone && !broken && <Settings desk={shown} faults={faults} />}
        </div>
        <p className="dt-sr-only" role="status">{said.text}{said.n % 2 ? '\u00a0' : ''}</p>
      </div>

      {gone && <Gone what={gone} onUndo={() => undo?.()} onDone={forget} />}
      {adding && <KindDialog onChoose={(type) => { setAdding(undefined); setOutlined(false); desk.add(type, adding.at); }} onClose={() => setAdding(undefined)} />}
      <UsedDialog d={definition} asked={asked} onKeep={leaveIt} />
      {state.kind === 'changed' && (
        <ConflictDialog
          mine={spoken(keeping.mine)}
          theirs={read(state.theirs, builder.lists)}
          onSettle={(keep) => {
            if (keep === 'theirs') {
              const theirs = read(state.theirs, builder.lists);
              keeping.show(theirs);
              desk.change(theirs, { spot: null, said: WORDS.conflict.tookTheirs });
              onMessage(WORDS.conflict.tookTheirs);
            }
            keeping.settleWith(state.theirs);
          }}
        />
      )}
      {editing && (
        <ResourceFormDialog
          config={config}
          open
          record={record}
          onClose={() => setEditing(false)}
          onError={(message) => onMessage(message, 'error')}
          onSaved={async (message, severity) => {
            await keeping.refresh();
            setEditing(false);
            onMessage(message, severity);
          }}
        />
      )}
      {publishing && publish && (
        <Publish
          config={config}
          action={publish}
          name={title}
          keeping={keeping}
          onFound={(found) => setRefused({ about: definition, problems: found })}
          onStale={(modified) => (modified ? keeping.refresh() : reload())}
          onDone={onClose}
          onClose={() => setPublishing(false)}
          onMessage={onMessage}
        />
      )}
      {steps.dialog}
    </>
  );
}
