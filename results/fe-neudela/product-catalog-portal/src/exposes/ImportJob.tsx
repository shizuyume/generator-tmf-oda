import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/import-job'), {
  pageName: 'ImportJob',
});
