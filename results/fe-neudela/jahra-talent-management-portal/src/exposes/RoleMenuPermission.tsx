import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/role-menu-permission'), {
  pageName: 'RoleMenuPermission',
});
