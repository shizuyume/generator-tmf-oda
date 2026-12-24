import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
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
import type { ResourceConfig } from './types';

interface Props {
  config: ResourceConfig;
  /** Inside another page (the tab of a nested resource): the list only, and records open there. */
  embedded?: boolean;
  onOpen?: (id: string) => void;
}

/** One resource: its list, a record, or a form, wherever the place says one is. */
export default function ResourcePage(props: Readonly<Props>) {
  const around = useContext(PlaceContext);
  return around && !props.embedded ? <Page {...props} /> : <MemoryPlace><Page {...props} /></MemoryPlace>;
}

function Page({ config: whole, embedded = false, onOpen }: Readonly<Props>) {
  const { may } = useAccess();
  // the answers of `may` change only when the user signs in as somebody else
  const rights = JSON.stringify((['read', 'create', 'update', 'delete'] as const).map((a) => may(whole.service, a)));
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

  const open = useCallback((id: string) => (onOpen ? onOpen(id) : go({ id })), [go, onOpen]);
  const fail = useCallback((message: string) => showToast(message, 'error'), [showToast]);
  const changed = useCallback((message: string, severity?: ToastSeverity) => {
    showToast(message, severity);
    setChanges((n) => n + 1);
  }, [showToast]);
  /** After a save: on to the new record, or back to where the form was opened. */
  const saved = useCallback(async (message: string, severity?: ToastSeverity, record?: { id?: unknown }) => {
    changed(message, severity);
    if (!stillHere()) return;
    unsaved.current = false;
    if (place.form === 'new' && record?.id && canOpen && !embedded && layout?.afterCreate !== 'list') go({ id: String(record.id) }, { replace: true });
    else up();
  }, [canOpen, changed, embedded, go, layout, place.form, stillHere, unsaved, up]);

  const creating = place.form === 'new' && canCreate;
  const editing = place.form === 'edit' && !!place.fromList && canEdit;
  // an address of something this page does not have
  const nowhere = (place.form === 'new' && !canCreate) || (!!place.id && !canOpen && !editing);
  useEffect(() => { if (nowhere) go({}, { replace: true }); }, [nowhere, go]);

  const formProps = { config, onClose: up, onSaved: saved, onError: fail };
  const formHere = creating ? <ResourceFormDialog {...formProps} open /> : editing ? <RecordForm {...formProps} id={place.id!} /> : null;
  const showsRecord = canOpen && !!place.id && !place.fromList;

  return (
    <>
      {showsRecord && <ResourceDetailPage key={place.id} config={config} id={place.id!} onMessage={changed} />}
      {!showsRecord && !(formHere && asPage) && (
        <ResourceListPage
          config={config}
          embedded={embedded}
          changes={changes}
          onOpen={canOpen || onOpen ? open : undefined}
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
