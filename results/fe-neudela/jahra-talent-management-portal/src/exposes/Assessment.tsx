import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/assessment'), {
  pageName: 'Assessment',
});
