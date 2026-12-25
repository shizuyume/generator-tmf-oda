import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/user-access-domain'), {
  pageName: 'UserAccessDomain',
});
