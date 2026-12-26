// Shell of this app: brand, theme storage key and the sidebar pages (in order).
import type { ComponentType, ReactNode } from 'react';
import { LayoutDashboard, Package, ShoppingCart } from 'lucide-react';
import OverviewPage from '../pages/overview';
import Order from '../exposes/Order';
import Product from '../exposes/Product';

export interface NavItem {
  path: string;
  label: string;
  icon: ReactNode;
  page: ComponentType;
}

export const BRAND = {
  logoLetter: 'G',
  title: 'Galeri Tema',
  caption: 'Portal',
};

export const THEME_STORAGE_KEY = 'theme-gallery-portal:theme';

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Beranda', icon: <LayoutDashboard size={18} />, page: OverviewPage },
  { path: '/order', label: 'Pesanan', icon: <ShoppingCart size={18} />, page: Order },
  { path: '/product', label: 'Produk', icon: <Package size={18} />, page: Product },
];
