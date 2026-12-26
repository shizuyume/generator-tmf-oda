// What the page for developers shows about the API and this frontend: values from the API spec and this app's exposes.
import { orderService } from './services';
import type { ApiInfo, EventSummary, FederationSummary, ModuleSummary, OperationSummary, ResourceSummary } from '../pages/overview/summary';

export const API_INFO: ApiInfo = {
  tmfNumber: '',
  title: 'Galeri Tema',
  version: '1.0.0',
  description: 'Galeri Tema API v1.0.0.',
  basePath: '/tmf-api/themeGallery/v1',
  authHeader: 'X-API-Key',
};

export const RESOURCES: ResourceSummary[] = [
  {
    name: 'Order',
    description: 'Pesanan of the Galeri Tema API.',
    route: '/order',
    pageLabel: 'Pesanan',
    collectionPath: '/order',
    itemPath: '/order/{id}',
    requiredOnCreate: ['customerName', 'orderDate', 'paymentMethod', 'total', 'product'],
    subResources: [],
  },
  {
    name: 'Product',
    description: 'Produk of the Galeri Tema API.',
    route: '/product',
    pageLabel: 'Produk',
    collectionPath: '/product',
    itemPath: '/product/{id}',
    requiredOnCreate: ['name', 'price', 'stock', 'status'],
    subResources: [],
  },
];

export const OPERATIONS: OperationSummary[] = [
  { method: 'GET', path: '/order', operationId: 'listOrder', summary: 'List order', success: ['200'] },
  { method: 'POST', path: '/order', operationId: 'createOrder', summary: 'Create order', success: ['201'] },
  { method: 'GET', path: '/order/{id}', operationId: 'retrieveOrder', summary: 'Retrieve order', success: ['200'] },
  { method: 'PATCH', path: '/order/{id}', operationId: 'updateOrder', summary: 'Update order', success: ['200'] },
  { method: 'DELETE', path: '/order/{id}', operationId: 'deleteOrder', summary: 'Delete order', success: ['204'] },
  { method: 'GET', path: '/product', operationId: 'listProduct', summary: 'List product', success: ['200'] },
  { method: 'POST', path: '/product', operationId: 'createProduct', summary: 'Create product', success: ['201'] },
  { method: 'GET', path: '/product/{id}', operationId: 'retrieveProduct', summary: 'Retrieve product', success: ['200'] },
  { method: 'PATCH', path: '/product/{id}', operationId: 'updateProduct', summary: 'Update product', success: ['200'] },
  { method: 'DELETE', path: '/product/{id}', operationId: 'deleteProduct', summary: 'Delete product', success: ['204'] },
];

export const EVENTS: EventSummary[] = [
  { name: 'orderCreateEvent', kind: 'Create', listenerPath: '/listener/orderCreateEvent' },
  { name: 'orderAttributeValueChangeEvent', kind: 'Attribute value change', listenerPath: '/listener/orderAttributeValueChangeEvent' },
  { name: 'orderStateChangeEvent', kind: 'State change', listenerPath: '/listener/orderStateChangeEvent' },
  { name: 'orderDeleteEvent', kind: 'Delete', listenerPath: '/listener/orderDeleteEvent' },
  { name: 'productCreateEvent', kind: 'Create', listenerPath: '/listener/productCreateEvent' },
  { name: 'productAttributeValueChangeEvent', kind: 'Attribute value change', listenerPath: '/listener/productAttributeValueChangeEvent' },
  { name: 'productStateChangeEvent', kind: 'State change', listenerPath: '/listener/productStateChangeEvent' },
  { name: 'productDeleteEvent', kind: 'Delete', listenerPath: '/listener/productDeleteEvent' },
];

export const MODULES: ModuleSummary[] = [
  { key: './Order', pageName: 'Order', route: '/order', label: 'Pesanan' },
  { key: './Product', pageName: 'Product', route: '/product', label: 'Produk' },
];

/** This app as a Module Federation remote (vite.config.ts). */
export const FEDERATION: FederationSummary = {
  name: 'theme_gallery_portal',
  remoteEntry: 'remoteEntry.js',
  shared: ['react', 'react-dom', 'neudela'],
};

/** Read cheaply for the live KPI: `limit=1`, total from X-Total-Count. */
export const countPrimaryResource = orderService.list;
export const PRIMARY_RESOURCE_NOUN = 'Pesanan';
