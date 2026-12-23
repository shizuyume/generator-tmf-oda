import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/export-job'), {
  pageName: 'ExportJob',
});
