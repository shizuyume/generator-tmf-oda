import { useEffect } from 'react';
import type { ComponentProps } from 'react';
import { FormSkeleton } from '../layout/FormPage';
import { getErrorMessage } from '../service';
import ResourceFormDialog from './ResourceFormDialog';
import { useRecord } from './useRecord';

/** The form of a record that was picked in the list: the list does not have all of it. */
export default function RecordForm({ id, ...form }: Readonly<{ id: string } & Omit<ComponentProps<typeof ResourceFormDialog>, 'open' | 'record'>>) {
  const { config, onClose, onError } = form;
  const { record, error } = useRecord(config.service, id);
  useEffect(() => {
    if (!error) return;
    onError(getErrorMessage(error));
    onClose();
    // once per failure
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  if (record) return <ResourceFormDialog {...form} open record={record} />;
  return config.layout?.form?.mode === 'page' ? <FormSkeleton label={config.detail?.loadingText} /> : null;
}
