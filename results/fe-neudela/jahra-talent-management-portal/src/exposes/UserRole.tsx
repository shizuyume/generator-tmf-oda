import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/user-role'), {
  pageName: 'UserRole',
});
