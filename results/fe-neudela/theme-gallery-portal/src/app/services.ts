// Resource collections of this app's API (paths under TMF_BASE, src/app/env.ts).
import { resourceService } from '../service/resource';
import type { Order, Order_FVO, Order_MVO, Product, Product_FVO, Product_MVO } from '../types';

export const orderService = resourceService<Order, Order_FVO, Order_MVO>('/order');
export const productService = resourceService<Product, Product_FVO, Product_MVO>('/product');
