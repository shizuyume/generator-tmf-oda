import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/category'), {
  pageName: 'Category',
});
