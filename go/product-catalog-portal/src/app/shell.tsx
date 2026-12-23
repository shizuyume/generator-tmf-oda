// Shell of this app: brand, theme storage key and the sidebar pages (in order).
import type { ComponentType, ReactNode } from 'react';
import { BellRing, BookOpen, Download, FileText, FolderTree, LayoutDashboard, Package, Tag, Upload } from 'lucide-react';
import OverviewPage from '../pages/overview';
import Category from '../exposes/Category';
import ExportJob from '../exposes/ExportJob';
import ImportJob from '../exposes/ImportJob';
import ProductCatalog from '../exposes/ProductCatalog';
import ProductOffering from '../exposes/ProductOffering';
import ProductOfferingPrice from '../exposes/ProductOfferingPrice';
import ProductSpecification from '../exposes/ProductSpecification';
import Hub from '../exposes/Hub';

export interface NavItem {
  path: string;
  label: string;
  icon: ReactNode;
  page: ComponentType;
  /** Re-clicking the nav item remounts the page (back from the detail view to the list). */
  remountOnNav: boolean;
}

export const BRAND = {
  logoLetter: 'P',
  title: 'Product Catalog',
  caption: 'TMF620 Product Catalog Management',
};

export const THEME_STORAGE_KEY = 'product-catalog-portal:theme';

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Overview', icon: <LayoutDashboard size={18} />, page: OverviewPage, remountOnNav: false },
  { path: '/category', label: 'Categories', icon: <FolderTree size={18} />, page: Category, remountOnNav: true },
  { path: '/export-job', label: 'Export Jobs', icon: <Upload size={18} />, page: ExportJob, remountOnNav: true },
  { path: '/import-job', label: 'Import Jobs', icon: <Download size={18} />, page: ImportJob, remountOnNav: true },
  { path: '/product-catalog', label: 'Product Catalogs', icon: <BookOpen size={18} />, page: ProductCatalog, remountOnNav: true },
  { path: '/product-offering', label: 'Product Offerings', icon: <Package size={18} />, page: ProductOffering, remountOnNav: true },
  { path: '/product-offering-price', label: 'Product Offering Prices', icon: <Tag size={18} />, page: ProductOfferingPrice, remountOnNav: true },
  { path: '/product-specification', label: 'Product Specifications', icon: <FileText size={18} />, page: ProductSpecification, remountOnNav: true },
  { path: '/hub', label: 'Event Hub', icon: <BellRing size={18} />, page: Hub, remountOnNav: true },
];
