import { useCallback, useEffect, useState } from 'react';
import { isAborted } from '../service';
import type { ResourceService } from './types';

type Rec = Record<string, any>;

/** A record by its id, read when the page opens; `reload` reads it again without showing a skeleton. */
export function useRecord(service: ResourceService, id: string) {
  const [record, setRecord] = useState<Rec | null>(null);
  const [error, setError] = useState<unknown>(null);

  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      setRecord(await service.get!(id, signal));
      setError(null);
    } catch (err) {
      if (!isAborted(err)) setError(err);
    }
  }, [service, id]);

  useEffect(() => {
    const request = new AbortController();
    void reload(request.signal);
    return () => request.abort();
  }, [reload]);

  const retry = useCallback(() => { setError(null); void reload(); }, [reload]);
  return { record, error, reload, retry };
}
