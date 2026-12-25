import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/permission'), {
  pageName: 'Permission',
});
