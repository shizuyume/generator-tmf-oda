import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/role-permission'), {
  pageName: 'RolePermission',
});
