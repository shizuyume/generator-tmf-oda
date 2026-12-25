import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/app-configuration'), {
  pageName: 'AppConfiguration',
});
