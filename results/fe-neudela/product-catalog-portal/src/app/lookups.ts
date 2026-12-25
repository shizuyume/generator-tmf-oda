// Relation lookups of this app: one per referenced entity, each calling the API that owns it.
import { searchLookup } from '../service/lookupService';
import type { LookupConfig, LookupMore } from '../service/lookupService';

const S_LAAPI_URL = import.meta.env.VITE_S_LA_API_BASE_URL;
const SERVICE_CANDIDATE_API_URL = import.meta.env.VITE_SERVICE_CANDIDATE_API_BASE_URL;
const RESOURCE_CANDIDATE_API_URL = import.meta.env.VITE_RESOURCE_CANDIDATE_API_BASE_URL;
const PLACE_API_URL = import.meta.env.VITE_PLACE_API_BASE_URL;
const CHANNEL_API_URL = import.meta.env.VITE_CHANNEL_API_BASE_URL;
const AGREEMENT_MANAGEMENT_URL = import.meta.env.VITE_AGREEMENT_API_BASE_URL;
const MARKET_SEGMENT_API_URL = import.meta.env.VITE_MARKET_SEGMENT_API_BASE_URL;
const POLICY_MANAGEMENT_URL = import.meta.env.VITE_POLICY_API_BASE_URL;
const INTENT_SPECIFICATION_API_URL = import.meta.env.VITE_INTENT_SPECIFICATION_API_BASE_URL;
const SERVICE_CATALOG_MANAGEMENT_URL = import.meta.env.VITE_SERVICE_CATALOG_API_BASE_URL;
const RESOURCE_CATALOG_MANAGEMENT_URL = import.meta.env.VITE_RESOURCE_CATALOG_API_BASE_URL;

export const LOOKUPS: Record<string, LookupConfig> = {
  category: {
    noun: 'categories',
    service: 'Product Catalog Management',
    own: true,
    path: '/category',
    limit: 20,
    labelFields: ['name'],
  },
  productOffering: {
    noun: 'product offerings',
    service: 'Product Catalog Management',
    own: true,
    path: '/productOffering',
    limit: 20,
    labelFields: ['name'],
  },
  sLA: {
    noun: 'slas',
    service: 'Sla API',
    baseUrl: S_LAAPI_URL,
    basePath: '/tmf-api/unresolved',
    path: '/sLA',
    queryParam: 'name',
    limit: 20,
    labelField: 'name',
    valueField: 'id',
  },
  serviceCandidate: {
    noun: 'service candidates',
    service: 'Service Candidate API',
    baseUrl: SERVICE_CANDIDATE_API_URL,
    basePath: '/tmf-api/unresolved',
    path: '/serviceCandidate',
    queryParam: 'name',
    limit: 20,
    labelField: 'name',
    valueField: 'id',
  },
  resourceCandidate: {
    noun: 'resource candidates',
    service: 'Resource Candidate API',
    baseUrl: RESOURCE_CANDIDATE_API_URL,
    basePath: '/tmf-api/unresolved',
    path: '/resourceCandidate',
    queryParam: 'name',
    limit: 20,
    labelField: 'name',
    valueField: 'id',
  },
  productSpecification: {
    noun: 'product specifications',
    service: 'Product Catalog Management',
    own: true,
    path: '/productSpecification',
    limit: 20,
    labelFields: ['name'],
  },
  place: {
    noun: 'places',
    service: 'Place API',
    baseUrl: PLACE_API_URL,
    basePath: '/tmf-api/unresolved',
    path: '/place',
    queryParam: 'name',
    limit: 20,
    labelField: 'name',
    valueField: 'id',
  },
  channel: {
    noun: 'channels',
    service: 'Channel API',
    baseUrl: CHANNEL_API_URL,
    basePath: '/tmf-api/unresolved',
    path: '/channel',
    queryParam: 'name',
    limit: 20,
    labelField: 'name',
    valueField: 'id',
  },
  productOfferingPrice: {
    noun: 'product offering prices',
    service: 'Product Catalog Management',
    own: true,
    path: '/productOfferingPrice',
    limit: 20,
    labelFields: ['name'],
  },
  agreement: {
    noun: 'agreements',
    service: 'Agreement Management',
    baseUrl: AGREEMENT_MANAGEMENT_URL,
    basePath: '/tmf-api/agreementManagement/v4',
    path: '/agreement',
    queryParam: 'name',
    limit: 20,
    labelField: 'name',
    valueField: 'id',
  },
  marketSegment: {
    noun: 'market segments',
    service: 'Market Segment API',
    baseUrl: MARKET_SEGMENT_API_URL,
    basePath: '/tmf-api/unresolved',
    path: '/marketSegment',
    queryParam: 'name',
    limit: 20,
    labelField: 'name',
    valueField: 'id',
  },
  policy: {
    noun: 'policies',
    service: 'Policy Management',
    baseUrl: POLICY_MANAGEMENT_URL,
    basePath: '/tmf-api/policyManagement/v5',
    path: '/policy',
    queryParam: 'name',
    limit: 20,
    labelField: 'name',
    valueField: 'id',
  },
  intentSpecification: {
    noun: 'intent specifications',
    service: 'Intent Specification API',
    baseUrl: INTENT_SPECIFICATION_API_URL,
    basePath: '/tmf-api/unresolved',
    path: '/intentSpecification',
    queryParam: 'name',
    limit: 20,
    labelField: 'name',
    valueField: 'id',
  },
  serviceSpecification: {
    noun: 'service specifications',
    service: 'Service Catalog Management',
    baseUrl: SERVICE_CATALOG_MANAGEMENT_URL,
    basePath: '/tmf-api/serviceCatalogManagement/v5',
    path: '/serviceSpecification',
    queryParam: 'name',
    limit: 20,
    labelField: 'name',
    valueField: 'id',
  },
  resourceSpecification: {
    noun: 'resource specifications',
    service: 'Resource Catalog Management',
    baseUrl: RESOURCE_CATALOG_MANAGEMENT_URL,
    basePath: '/tmf-api/resourceCatalogManagement/v5',
    path: '/resourceSpecification',
    queryParam: 'name',
    limit: 20,
    labelField: 'name',
    valueField: 'id',
  },
};

/** Base-URL env var of each lookup (shown on the Overview). */
export const LOOKUP_ENV: Record<string, string> = {
  sLA: 'VITE_S_LA_API_BASE_URL',
  serviceCandidate: 'VITE_SERVICE_CANDIDATE_API_BASE_URL',
  resourceCandidate: 'VITE_RESOURCE_CANDIDATE_API_BASE_URL',
  place: 'VITE_PLACE_API_BASE_URL',
  channel: 'VITE_CHANNEL_API_BASE_URL',
  agreement: 'VITE_AGREEMENT_API_BASE_URL',
  marketSegment: 'VITE_MARKET_SEGMENT_API_BASE_URL',
  policy: 'VITE_POLICY_API_BASE_URL',
  intentSpecification: 'VITE_INTENT_SPECIFICATION_API_BASE_URL',
  serviceSpecification: 'VITE_SERVICE_CATALOG_API_BASE_URL',
  resourceSpecification: 'VITE_RESOURCE_CATALOG_API_BASE_URL',
};

/** The referenced *Ref type of each lookup. */
export const LOOKUP_REFS: Record<string, string> = {
  category: 'CategoryRef',
  productOffering: 'ProductOfferingRef',
  sLA: 'SLARef',
  serviceCandidate: 'ServiceCandidateRef',
  resourceCandidate: 'ResourceCandidateRef',
  productSpecification: 'ProductSpecificationRef',
  place: 'PlaceRef',
  channel: 'ChannelRef',
  productOfferingPrice: 'ProductOfferingPriceRef',
  agreement: 'AgreementRef',
  marketSegment: 'MarketSegmentRef',
  policy: 'PolicyRef',
  intentSpecification: 'IntentSpecificationRef',
  serviceSpecification: 'ServiceSpecificationRef',
  resourceSpecification: 'ResourceSpecificationRef',
};

/** Stable search functions, one per lookup (the form keeps one state per key). */
export const LOOKUP_FNS = Object.fromEntries(
  Object.entries(LOOKUPS).map(([key, config]) => [key, (query: string, signal?: AbortSignal, more?: LookupMore) => searchLookup(config, query, signal, more)]),
);
