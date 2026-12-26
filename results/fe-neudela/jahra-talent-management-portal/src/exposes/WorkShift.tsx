import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/work-shift'), {
  pageName: 'WorkShift',
});
