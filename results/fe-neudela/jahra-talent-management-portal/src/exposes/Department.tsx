import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/department'), {
  pageName: 'Department',
});
