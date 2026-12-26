// Relation lookups of this app: one per referenced entity, each calling the API that owns it.
import { searchLookup } from '../service/lookupService';
import type { LookupConfig, LookupMore } from '../service/lookupService';

export const LOOKUPS: Record<string, LookupConfig> = {
  product: {
    noun: 'produk',
    service: 'Galeri Tema',
    own: true,
    path: '/product',
    limit: 20,
    labelFields: ['name'],
    detail: '',
  },
};

/** Base-URL env var of each lookup (shown on the Overview). */
export const LOOKUP_ENV: Record<string, string> = {};

/** The referenced *Ref type of each lookup. */
export const LOOKUP_REFS: Record<string, string> = { product: 'ProductRef' };

/** Stable search functions, one per lookup (the form keeps one state per key). */
export const LOOKUP_FNS = Object.fromEntries(
  Object.entries(LOOKUPS).map(([key, config]) => [key, (query: string, signal?: AbortSignal, more?: LookupMore) => searchLookup(config, query, signal, more)]),
);
