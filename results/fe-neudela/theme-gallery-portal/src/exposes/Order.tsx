import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/order'), {
  pageName: 'Order',
});
