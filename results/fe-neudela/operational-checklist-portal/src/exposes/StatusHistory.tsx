import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/status-history'), {
  pageName: 'StatusHistory',
});
