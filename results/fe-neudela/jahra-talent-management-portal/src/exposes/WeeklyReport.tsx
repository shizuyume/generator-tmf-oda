import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/weekly-report'), {
  pageName: 'WeeklyReport',
});
