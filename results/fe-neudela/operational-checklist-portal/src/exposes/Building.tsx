import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/building'), {
  pageName: 'Building',
});
