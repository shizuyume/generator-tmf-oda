import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/user'), {
  pageName: 'User',
});
