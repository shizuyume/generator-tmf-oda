import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/floor'), {
  pageName: 'Floor',
});
