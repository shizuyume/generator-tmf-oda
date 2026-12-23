/**
 * TMF620 Product Catalog Management v5.0.0 — TypeScript types, from the neudela-fe/v1 spec
 * (`app.schemas`, aligned with the OAS). Optional unless the OAS / backend requires it.
 */

export interface ProductOfferingRef {
  id: string;
  href?: string;
  name?: string;
  version?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
  '@referredType'?: string;
}

export interface CategoryRef {
  id: string;
  href?: string;
  name?: string;
  version?: string;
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
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface ProductOfferingTerm {
  id?: string;
  href?: string;
  description?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface ProductOfferingPriceRefOrValue {
  id?: string;
  href?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface BundledGroupProductOffering {
  id?: string;
  href?: string;
  name?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface AttachmentRefOrValue {
  id?: string;
  href?: string;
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
  atValueSchemaLocation?: string;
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
  productSpecification?: ProductSpecificationRef;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface AllowedProductAction {
  id?: string;
  href?: string;
  action?: string;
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
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface TaxItem {
  id?: string;
  href?: string;
  taxCategory?: string;
  '@type'?: string;
  '@baseType'?: string;
  '@schemaLocation'?: string;
}

export interface BundledProductSpecification {
  id?: string;
  href?: string;
  lifecycleStatus?: string;
  name?: string;
  version?: string;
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
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  /** Not in the OAS — added by the backend. */
  createdDate?: string;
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
  version?: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
  name: string;
  productOffering?: ProductOfferingRef[];
  subCategory?: CategoryRef[];
  '@type': string;
}

/** Update body (MVO). */
export interface Category_MVO {
  description?: string;
  isRoot?: boolean;
  version?: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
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
  /** Not in the OAS — added by the backend. */
  createdDate?: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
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
  /** Not in the OAS — added by the backend. */
  createdDate?: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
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
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  /** Not in the OAS — added by the backend. */
  createdDate?: string;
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
  version?: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
  name: string;
  relatedParty?: RelatedPartyRefOrPartyRoleRef[];
  category?: CategoryRef[];
  '@type': string;
}

/** Update body (MVO). */
export interface ProductCatalog_MVO {
  description?: string;
  catalogType?: string;
  version?: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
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
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  /** Not in the OAS — added by the backend. */
  createdDate?: string;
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
  version?: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus: string;
  name: string;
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
  version?: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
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
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
  /** Not in the OAS — added by the backend. */
  createdDate?: string;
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
  version?: string;
  recurringChargePeriodType?: string;
  recurringChargePeriodLength?: number;
  isBundle?: boolean;
  percentage?: number;
  name: string;
  priceType: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus: string;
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
  version?: string;
  recurringChargePeriodType?: string;
  recurringChargePeriodLength?: number;
  isBundle?: boolean;
  percentage?: number;
  name?: string;
  priceType?: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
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
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
  /** Not in the OAS — added by the backend. */
  createdDate?: string;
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
  version?: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus: string;
  name: string;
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
  version?: string;
  /** Not in the OAS — added by the backend. */
  lastUpdate?: string;
  lifecycleStatus?: string;
  name?: string;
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
