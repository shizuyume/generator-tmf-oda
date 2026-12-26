import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/leave-quota'), {
  pageName: 'LeaveQuota',
});
