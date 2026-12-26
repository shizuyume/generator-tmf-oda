import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/request'), {
  pageName: 'Request',
});
