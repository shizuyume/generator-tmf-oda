import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/hire-request'), {
  pageName: 'HireRequest',
});
