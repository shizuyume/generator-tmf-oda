import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/shift-assignment'), {
  pageName: 'ShiftAssignment',
});
