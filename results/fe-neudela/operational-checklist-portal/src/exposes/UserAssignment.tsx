import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/user-assignment'), {
  pageName: 'UserAssignment',
});
