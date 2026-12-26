import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/attendance'), {
  pageName: 'Attendance',
});
