import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/menu'), {
  pageName: 'Menu',
});
