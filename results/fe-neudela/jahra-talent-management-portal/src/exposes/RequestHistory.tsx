import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/request-history'), {
  pageName: 'RequestHistory',
});
