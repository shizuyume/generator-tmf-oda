import { lazy, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Toast, useToast } from '../components/Toast';
import type { ToastSeverity } from '../components/Toast';
import { useAccess } from '../service/access';
import MemoryPlace from './MemoryPlace';
import RecordForm from './RecordForm';
import ResourceDetailPage from './ResourceDetailPage';
import ResourceFormDialog from './ResourceFormDialog';
import ResourceListPage from './ResourceListPage';
import { permitted } from './permitted';
import { PlaceContext, usePlace, useStillHere } from './place';
import type { Place } from './place';
import type { ResourceConfig } from './types';

// only some services have records that are forms
const FillPage = lazy(() => import('../fill/FillPage'));
const BuilderPage = lazy(() => import('../builder/BuilderPage'));

interface Props {
  config: ResourceConfig;
  /** Inside another page (the tab of a nested resource, or of records that refer to one): the list only, and records open there. */
  embedded?: boolean;
  onOpen?: (id: string, form?: Place['form']) => void;
  hrefOf?: (id: string) => string;
  /** Embedded: the form for a new one is open. */
  creating?: boolean;
  /** Embedded: something was added, changed or deleted. */
  onChange?: () => void;
}

/** One resource: its list, a record, or a form, wherever the place says one is. */
export default function ResourcePage(props: Readonly<Props>) {
  const around = useContext(PlaceContext);
  return around && !props.embedded ? <Page {...props} /> : <MemoryPlace hrefOf={props.hrefOf} form={props.creating ? 'new' : undefined}><Page {...props} /></MemoryPlace>;
}

function Page({ config: whole, embedded = false, onOpen, onChange }: Readonly<Props>) {
  const { may } = useAccess();
  // the answers of `may` change only when the user signs in as somebody else
  const rights = JSON.stringify(['read', 'create', 'update', 'delete', 'fill', ...(whole.actions ?? []).map((a) => a.name)].map((a) => may(whole.service, a)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const config = useMemo(() => permitted(whole, may), [whole, rights]);
  const { place, go, up, unsaved } = usePlace();
  const stillHere = useStillHere();
  const { toast, showToast, closeToast } = useToast();
  /** Counts what was changed here: the list is read again after each. */
  const [changes, setChanges] = useState(0);
  const { detail, form, layout, list, service } = config;
  const asPage = layout?.form?.mode === 'page';
  const canOpen = !!(detail && service.get);
  const canCreate = !!(form && list.card.primaryAction);
  const canEdit = !!(form?.edit && service.patch && service.get);

  const open = useCallback((id: string, form?: Place['form']) => (onOpen ? onOpen(id, form) : go({ id, form })), [go, onOpen]);
  const fail = useCallback((message: string) => showToast(message, 'error'), [showToast]);
  const changed = useCallback((message: string, severity?: ToastSeverity) => {
    showToast(message, severity);
    setChanges((n) => n + 1);
    onChange?.();
  }, [showToast, onChange]);
  /** A form that has just been made is empty: it is put together first. */
  const openNew = useCallback((id: string) => open(id, config.builder ? 'build' : undefined), [config.builder, open]);
  /** After a save: on to the new record, or back to where the form was opened. */
  const saved = useCallback(async (message: string, severity?: ToastSeverity, record?: { id?: unknown }) => {
    changed(message, severity);
    if (!stillHere()) return;
    unsaved.current = false;
    const made = place.form === 'new' && record?.id && canOpen ? String(record.id) : null;
    if (made && !embedded && layout?.afterCreate !== 'list') go({ id: made, form: config.builder ? 'build' : undefined }, { replace: true });
    else if (made && onOpen && config.builder) openNew(made);
    else up();
  }, [canOpen, changed, config.builder, embedded, go, layout, onOpen, openNew, place.form, stillHere, unsaved, up]);

  const creating = place.form === 'new' && canCreate;
  const editing = place.form === 'edit' && !!place.fromList && canEdit;
  const filling = place.form === 'fill' && !!config.fill;
  const building = place.form === 'build' && !!config.builder;
  // an address of something this page does not have
  const nowhere = (place.form === 'new' && !canCreate) || (place.form === 'fill' && !filling) || (place.form === 'build' && !building) || (!!place.id && !canOpen && !editing && !filling);
  useEffect(() => { if (nowhere) go({}, { replace: true }); }, [nowhere, go]);

  const making = form?.making;
  // the layout is about the fields of the other form
  const newOne = useMemo(() => (making ? { ...config, form: making, layout: undefined } : config), [config, making]);
  const formProps = { config, onClose: up, onSaved: saved, onError: fail };
  const formHere = creating ? <ResourceFormDialog {...formProps} config={newOne} open /> : editing ? <RecordForm {...formProps} id={place.id!} /> : null;
  const showsRecord = canOpen && !!place.id && !place.fromList;

  if (filling || building) {
    const Own = filling ? FillPage : BuilderPage;
    return (
      <>
        <Own key={place.id} config={config} id={place.id!} onClose={up} onMessage={changed} />
        <Toast toast={toast} onClose={closeToast} />
      </>
    );
  }

  return (
    <>
      {showsRecord && <ResourceDetailPage key={place.id} config={config} id={place.id!} onMessage={changed} onNew={openNew} />}
      {!showsRecord && !(formHere && asPage) && (
        <ResourceListPage
          config={config}
          embedded={embedded}
          changes={changes}
          onOpen={canOpen || onOpen ? open : undefined}
          onNew={openNew}
          onChanged={onChange}
          onEdit={canEdit ? (id) => go({ id, form: 'edit', fromList: true }, { still: !asPage }) : undefined}
          onCreate={canCreate ? () => go({ form: 'new' }, { still: !asPage }) : undefined}
          onMessage={showToast}
        />
      )}
      {formHere}
      <Toast toast={toast} onClose={closeToast} />
    </>
  );
}
