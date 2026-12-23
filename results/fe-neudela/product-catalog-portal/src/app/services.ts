// Resource collections of this app's API (paths under TMF_BASE, src/app/env.ts).
import { resourceService } from '../service/resource';
import type { Category, Category_FVO, Category_MVO, ExportJob, ExportJob_FVO, ExportJob_MVO, Hub, Hub_FVO, ImportJob, ImportJob_FVO, ImportJob_MVO, ProductCatalog, ProductCatalog_FVO, ProductCatalog_MVO, ProductOffering, ProductOffering_FVO, ProductOffering_MVO, ProductOfferingPrice, ProductOfferingPrice_FVO, ProductOfferingPrice_MVO, ProductSpecification, ProductSpecification_FVO, ProductSpecification_MVO } from '../types';

export const categoryService = resourceService<Category, Category_FVO, Category_MVO>('/category');
export const exportJobService = resourceService<ExportJob, ExportJob_FVO, ExportJob_MVO>('/exportJob');
export const importJobService = resourceService<ImportJob, ImportJob_FVO, ImportJob_MVO>('/importJob');
export const productCatalogService = resourceService<ProductCatalog, ProductCatalog_FVO, ProductCatalog_MVO>('/productCatalog');
export const productOfferingService = resourceService<ProductOffering, ProductOffering_FVO, ProductOffering_MVO>('/productOffering');
export const productOfferingPriceService = resourceService<ProductOfferingPrice, ProductOfferingPrice_FVO, ProductOfferingPrice_MVO>('/productOfferingPrice');
export const productSpecificationService = resourceService<ProductSpecification, ProductSpecification_FVO, ProductSpecification_MVO>('/productSpecification');
export const hubService = resourceService<Hub, Hub_FVO>('/hub');
