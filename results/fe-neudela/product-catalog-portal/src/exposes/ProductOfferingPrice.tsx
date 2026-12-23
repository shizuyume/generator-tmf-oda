import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/product-offering-price'), {
  pageName: 'ProductOfferingPrice',
});
