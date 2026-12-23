/**
 * TMF620 Product Catalog Management v5.0.0 — TypeScript types, from the neudela-fe/v1 spec
 * (`app.schemas`, aligned with the OAS). Optional unless the OAS / backend requires it.
 */

export interface CategoryRef {
  id: string;
  href?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface ProductOfferingRef {
  id: string;
  href?: string;
  name?: string;
  version?: string;
  bundledProductOfferingOption?: Record<string, unknown>;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface SLARef {
  id: string;
  href?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface ServiceCandidateRef {
  id: string;
  href?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface ResourceCandidateRef {
  id: string;
  href?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface ProductSpecificationRef {
  id: string;
  href?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface PlaceRef {
  id: string;
  href?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface ChannelRef {
  id: string;
  href?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface AgreementRef {
  id: string;
  href?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface BundledProductOffering {
  id: string;
  href?: string;
  name?: string;
  version?: string;
  bundledProductOfferingOption?: Record<string, unknown>;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface MarketSegmentRef {
  id: string;
  href?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface ProductOfferingRelationship {
  id: string;
  href?: string;
  name?: string;
  version?: string;
  role?: string;
  relationshipType?: string;
  validFor?: Record<string, unknown>;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface PolicyRef {
  id: string;
  href?: string;
  name?: string;
  version?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface BundledProductOfferingPriceRelationship {
  id: string;
  href?: string;
  name?: string;
  version?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface ProductOfferingPriceRelationship {
  id: string;
  href?: string;
  name?: string;
  version?: string;
  role?: string;
  relationshipType?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface IntentSpecificationRef {
  id: string;
  href?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface ServiceSpecificationRef {
  id: string;
  href?: string;
  name?: string;
  version?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface ProductSpecificationRelationship {
  id: string;
  href?: string;
  name?: string;
  version?: string;
  relationshipType?: string;
  validFor?: Record<string, unknown>;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface ResourceSpecificationRef {
  id: string;
  href?: string;
  name?: string;
  version?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface RelatedPartyRefOrPartyRoleRef {
  id?: string;
  href?: string;
  role?: string;
  partyOrPartyRole?: Record<string, unknown>;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface ProductOfferingTerm {
  id?: string;
  href?: string;
  description?: string;
  name?: string;
  duration?: Record<string, unknown>;
  validFor?: Record<string, unknown>;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface ProductOfferingPriceRefOrValue {
  id?: string;
  href?: string;
  description?: string;
  recurringChargePeriodType?: string;
  name?: string;
  priceType?: string;
  lifecycleStatus?: string;
  recurringChargePeriodLength?: number;
  isBundle?: boolean;
  percentage?: number;
  lastUpdate?: string;
  validFor?: Record<string, unknown>;
  unitOfMeasure?: Record<string, unknown>;
  price?: Record<string, unknown>;
  bundledPopRelationship?: Record<string, unknown>[];
  popRelationship?: Record<string, unknown>[];
  prodSpecCharValueUse?: Record<string, unknown>[];
  productOfferingTerm?: Record<string, unknown>[];
  place?: Record<string, unknown>[];
  policy?: Record<string, unknown>[];
  pricingLogicAlgorithm?: Record<string, unknown>[];
  tax?: Record<string, unknown>[];
  externalIdentifier?: Record<string, unknown>[];
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface BundledGroupProductOffering {
  id?: string;
  href?: string;
  name?: string;
  bundledGroupProductOfferingOption?: Record<string, unknown>;
  bundledProductOffering?: Record<string, unknown>[];
  bundledGroupProductOffering?: Record<string, unknown>[];
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface AttachmentRefOrValue {
  id?: string;
  href?: string;
  name?: string;
  description?: string;
  url?: string;
  content?: string;
  attachmentType?: string;
  mimeType?: string;
  size?: Record<string, unknown>;
  validFor?: Record<string, unknown>;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface CharacteristicSpecification {
  id?: string;
  href?: string;
  name?: string;
  valueType?: string;
  description?: string;
  regex?: string;
  configurable?: boolean;
  minCardinality?: number;
  maxCardinality?: number;
  isUnique?: boolean;
  extensible?: boolean;
  '@valueSchemaLocation'?: string;
  validFor?: Record<string, unknown>;
  charSpecRelationship?: Record<string, unknown>[];
  characteristicValueSpecification?: Record<string, unknown>[];
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface ProductSpecificationCharacteristicValueUse {
  id?: string;
  href?: string;
  name?: string;
  description?: string;
  valueType?: string;
  minCardinality?: number;
  maxCardinality?: number;
  productSpecification?: ProductSpecificationRef;
  validFor?: Record<string, unknown>;
  productSpecCharacteristicValue?: Record<string, unknown>[];
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface AllowedProductAction {
  id?: string;
  href?: string;
  action?: string;
  validFor?: Record<string, unknown>;
  channel?: Record<string, unknown>[];
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface ExternalIdentifier {
  id?: string;
  href?: string;
  owner?: string;
  externalIdentifierType?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface PricingLogicAlgorithm {
  id?: string;
  href?: string;
  description?: string;
  name?: string;
  plaSpecId?: string;
  validFor?: Record<string, unknown>;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface TaxItem {
  id?: string;
  href?: string;
  taxCategory?: string;
  taxRate?: number;
  taxAmount?: Record<string, unknown>;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface BundledProductSpecification {
  id?: string;
  href?: string;
  lifecycleStatus?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface Category {
  id: string;
  href?: string;
  description?: string;
  isRoot?: boolean;
  version?: string;
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  parent?: CategoryRef;
  validFor?: Record<string, unknown>;
  productOffering?: ProductOfferingRef[];
  subCategory?: CategoryRef[];
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Category_FVO {
  description?: string;
  isRoot?: boolean;
  lastUpdate?: string;
  lifecycleStatus?: string;
  name: string;
  parent?: CategoryRef;
  validFor?: Record<string, unknown>;
  productOffering?: ProductOfferingRef[];
  subCategory?: CategoryRef[];
  '@type': string;
}

/** Update body (MVO). */
export interface Category_MVO {
  description?: string;
  isRoot?: boolean;
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  parent?: CategoryRef;
  validFor?: Record<string, unknown>;
  productOffering?: ProductOfferingRef[];
  subCategory?: CategoryRef[];
  '@type'?: string;
}

export interface ExportJob {
  id: string;
  href?: string;
  completionDate?: string;
  contentType?: string;
  creationDate?: string;
  errorLog?: string;
  path?: string;
  query?: string;
  status?: 'Not Started' | 'Running' | 'Succeeded' | 'Failed';
  url?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ExportJob_FVO {
  completionDate?: string;
  contentType?: string;
  creationDate?: string;
  errorLog?: string;
  path?: string;
  query?: string;
  status?: 'Not Started' | 'Running' | 'Succeeded' | 'Failed';
  url: string;
  '@type': string;
}

/** Update body (MVO). */
export interface ExportJob_MVO {
  completionDate?: string;
  contentType?: string;
  creationDate?: string;
  errorLog?: string;
  path?: string;
  query?: string;
  status?: 'Not Started' | 'Running' | 'Succeeded' | 'Failed';
  url?: string;
  '@type'?: string;
}

export interface ImportJob {
  id: string;
  href?: string;
  completionDate?: string;
  contentType?: string;
  creationDate?: string;
  errorLog?: string;
  path?: string;
  status?: 'Not Started' | 'Running' | 'Succeeded' | 'Failed';
  url?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ImportJob_FVO {
  completionDate?: string;
  contentType?: string;
  creationDate?: string;
  errorLog?: string;
  path?: string;
  status?: 'Not Started' | 'Running' | 'Succeeded' | 'Failed';
  url: string;
  '@type': string;
}

/** Update body (MVO). */
export interface ImportJob_MVO {
  completionDate?: string;
  contentType?: string;
  creationDate?: string;
  errorLog?: string;
  path?: string;
  status?: 'Not Started' | 'Running' | 'Succeeded' | 'Failed';
  url?: string;
  '@type'?: string;
}

export interface ProductCatalog {
  id: string;
  href?: string;
  description?: string;
  catalogType?: string;
  version?: string;
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  validFor?: Record<string, unknown>;
  relatedParty?: RelatedPartyRefOrPartyRoleRef[];
  category?: CategoryRef[];
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ProductCatalog_FVO {
  description?: string;
  catalogType?: string;
  lastUpdate?: string;
  lifecycleStatus?: string;
  name: string;
  validFor?: Record<string, unknown>;
  relatedParty?: RelatedPartyRefOrPartyRoleRef[];
  category?: CategoryRef[];
  '@type': string;
}

/** Update body (MVO). */
export interface ProductCatalog_MVO {
  description?: string;
  catalogType?: string;
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  validFor?: Record<string, unknown>;
  relatedParty?: RelatedPartyRefOrPartyRoleRef[];
  category?: CategoryRef[];
  '@type'?: string;
}

export interface ProductOffering {
  id: string;
  href?: string;
  description?: string;
  isBundle?: boolean;
  isSellable?: boolean;
  statusReason?: string;
  version?: string;
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  serviceLevelAgreement?: SLARef;
  serviceCandidate?: ServiceCandidateRef;
  resourceCandidate?: ResourceCandidateRef;
  productSpecification?: ProductSpecificationRef;
  validFor?: Record<string, unknown>;
  place?: PlaceRef[];
  channel?: ChannelRef[];
  category?: CategoryRef[];
  productOfferingTerm?: ProductOfferingTerm[];
  productOfferingPrice?: ProductOfferingPriceRefOrValue[];
  agreement?: AgreementRef[];
  bundledProductOffering?: BundledProductOffering[];
  bundledGroupProductOffering?: BundledGroupProductOffering[];
  attachment?: AttachmentRefOrValue[];
  marketSegment?: MarketSegmentRef[];
  productOfferingRelationship?: ProductOfferingRelationship[];
  productOfferingCharacteristic?: CharacteristicSpecification[];
  prodSpecCharValueUse?: ProductSpecificationCharacteristicValueUse[];
  policy?: PolicyRef[];
  allowedAction?: AllowedProductAction[];
  externalIdentifier?: ExternalIdentifier[];
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ProductOffering_FVO {
  description?: string;
  isBundle?: boolean;
  isSellable?: boolean;
  statusReason?: string;
  lastUpdate: string;
  lifecycleStatus: string;
  name: string;
  serviceLevelAgreement?: SLARef;
  serviceCandidate?: ServiceCandidateRef;
  resourceCandidate?: ResourceCandidateRef;
  productSpecification?: ProductSpecificationRef;
  validFor?: Record<string, unknown>;
  place?: PlaceRef[];
  channel?: ChannelRef[];
  category?: CategoryRef[];
  productOfferingTerm?: ProductOfferingTerm[];
  productOfferingPrice?: ProductOfferingPriceRefOrValue[];
  agreement?: AgreementRef[];
  bundledProductOffering?: BundledProductOffering[];
  bundledGroupProductOffering?: BundledGroupProductOffering[];
  attachment?: AttachmentRefOrValue[];
  marketSegment?: MarketSegmentRef[];
  productOfferingRelationship?: ProductOfferingRelationship[];
  productOfferingCharacteristic?: CharacteristicSpecification[];
  prodSpecCharValueUse?: ProductSpecificationCharacteristicValueUse[];
  policy?: PolicyRef[];
  allowedAction?: AllowedProductAction[];
  externalIdentifier?: ExternalIdentifier[];
  '@type': string;
}

/** Update body (MVO). */
export interface ProductOffering_MVO {
  description?: string;
  isBundle?: boolean;
  isSellable?: boolean;
  statusReason?: string;
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  serviceLevelAgreement?: SLARef;
  serviceCandidate?: ServiceCandidateRef;
  resourceCandidate?: ResourceCandidateRef;
  productSpecification?: ProductSpecificationRef;
  validFor?: Record<string, unknown>;
  place?: PlaceRef[];
  channel?: ChannelRef[];
  category?: CategoryRef[];
  productOfferingTerm?: ProductOfferingTerm[];
  productOfferingPrice?: ProductOfferingPriceRefOrValue[];
  agreement?: AgreementRef[];
  bundledProductOffering?: BundledProductOffering[];
  bundledGroupProductOffering?: BundledGroupProductOffering[];
  attachment?: AttachmentRefOrValue[];
  marketSegment?: MarketSegmentRef[];
  productOfferingRelationship?: ProductOfferingRelationship[];
  productOfferingCharacteristic?: CharacteristicSpecification[];
  prodSpecCharValueUse?: ProductSpecificationCharacteristicValueUse[];
  policy?: PolicyRef[];
  allowedAction?: AllowedProductAction[];
  externalIdentifier?: ExternalIdentifier[];
  '@type'?: string;
}

export interface ProductOfferingPrice {
  id: string;
  href?: string;
  description?: string;
  version?: string;
  recurringChargePeriodType?: string;
  recurringChargePeriodLength?: number;
  isBundle?: boolean;
  percentage?: number;
  name?: string;
  priceType?: string;
  lastUpdate?: string;
  lifecycleStatus?: string;
  validFor?: Record<string, unknown>;
  unitOfMeasure?: Record<string, unknown>;
  price?: Record<string, unknown>;
  bundledPopRelationship?: BundledProductOfferingPriceRelationship[];
  popRelationship?: ProductOfferingPriceRelationship[];
  prodSpecCharValueUse?: ProductSpecificationCharacteristicValueUse[];
  productOfferingTerm?: ProductOfferingTerm[];
  place?: PlaceRef[];
  policy?: PolicyRef[];
  pricingLogicAlgorithm?: PricingLogicAlgorithm[];
  tax?: TaxItem[];
  externalIdentifier?: ExternalIdentifier[];
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ProductOfferingPrice_FVO {
  description?: string;
  recurringChargePeriodType?: string;
  recurringChargePeriodLength?: number;
  isBundle?: boolean;
  percentage?: number;
  name: string;
  priceType: string;
  lastUpdate: string;
  lifecycleStatus: string;
  validFor?: Record<string, unknown>;
  unitOfMeasure?: Record<string, unknown>;
  price?: Record<string, unknown>;
  bundledPopRelationship?: BundledProductOfferingPriceRelationship[];
  popRelationship?: ProductOfferingPriceRelationship[];
  prodSpecCharValueUse?: ProductSpecificationCharacteristicValueUse[];
  productOfferingTerm?: ProductOfferingTerm[];
  place?: PlaceRef[];
  policy?: PolicyRef[];
  pricingLogicAlgorithm?: PricingLogicAlgorithm[];
  tax?: TaxItem[];
  externalIdentifier?: ExternalIdentifier[];
  '@type': string;
}

/** Update body (MVO). */
export interface ProductOfferingPrice_MVO {
  description?: string;
  recurringChargePeriodType?: string;
  recurringChargePeriodLength?: number;
  isBundle?: boolean;
  percentage?: number;
  name?: string;
  priceType?: string;
  lastUpdate?: string;
  lifecycleStatus?: string;
  validFor?: Record<string, unknown>;
  unitOfMeasure?: Record<string, unknown>;
  price?: Record<string, unknown>;
  bundledPopRelationship?: BundledProductOfferingPriceRelationship[];
  popRelationship?: ProductOfferingPriceRelationship[];
  prodSpecCharValueUse?: ProductSpecificationCharacteristicValueUse[];
  productOfferingTerm?: ProductOfferingTerm[];
  place?: PlaceRef[];
  policy?: PolicyRef[];
  pricingLogicAlgorithm?: PricingLogicAlgorithm[];
  tax?: TaxItem[];
  externalIdentifier?: ExternalIdentifier[];
  '@type'?: string;
}

export interface ProductSpecification {
  id: string;
  href?: string;
  brand?: string;
  description?: string;
  isBundle?: boolean;
  productNumber?: string;
  version?: string;
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  intentSpecification?: IntentSpecificationRef;
  validFor?: Record<string, unknown>;
  targetProductSchema?: Record<string, unknown>;
  category?: CategoryRef[];
  relatedParty?: RelatedPartyRefOrPartyRoleRef[];
  productSpecCharacteristic?: CharacteristicSpecification[];
  serviceSpecification?: ServiceSpecificationRef[];
  bundledProductSpecification?: BundledProductSpecification[];
  productSpecificationRelationship?: ProductSpecificationRelationship[];
  resourceSpecification?: ResourceSpecificationRef[];
  attachment?: AttachmentRefOrValue[];
  policy?: PolicyRef[];
  externalIdentifier?: ExternalIdentifier[];
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ProductSpecification_FVO {
  brand?: string;
  description?: string;
  isBundle?: boolean;
  productNumber?: string;
  lastUpdate: string;
  lifecycleStatus: string;
  name: string;
  intentSpecification?: IntentSpecificationRef;
  validFor?: Record<string, unknown>;
  targetProductSchema?: Record<string, unknown>;
  category?: CategoryRef[];
  relatedParty?: RelatedPartyRefOrPartyRoleRef[];
  productSpecCharacteristic?: CharacteristicSpecification[];
  serviceSpecification?: ServiceSpecificationRef[];
  bundledProductSpecification?: BundledProductSpecification[];
  productSpecificationRelationship?: ProductSpecificationRelationship[];
  resourceSpecification?: ResourceSpecificationRef[];
  attachment?: AttachmentRefOrValue[];
  policy?: PolicyRef[];
  externalIdentifier?: ExternalIdentifier[];
  '@type': string;
}

/** Update body (MVO). */
export interface ProductSpecification_MVO {
  brand?: string;
  description?: string;
  isBundle?: boolean;
  productNumber?: string;
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  intentSpecification?: IntentSpecificationRef;
  validFor?: Record<string, unknown>;
  targetProductSchema?: Record<string, unknown>;
  category?: CategoryRef[];
  relatedParty?: RelatedPartyRefOrPartyRoleRef[];
  productSpecCharacteristic?: CharacteristicSpecification[];
  serviceSpecification?: ServiceSpecificationRef[];
  bundledProductSpecification?: BundledProductSpecification[];
  productSpecificationRelationship?: ProductSpecificationRelationship[];
  resourceSpecification?: ResourceSpecificationRef[];
  attachment?: AttachmentRefOrValue[];
  policy?: PolicyRef[];
  externalIdentifier?: ExternalIdentifier[];
  '@type'?: string;
}

export interface Hub {
  id: string;
  href?: string;
  callback: string;
  query?: string;
  '@type'?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Hub_FVO {
  callback: string;
  query?: string;
  '@type'?: string;
}
