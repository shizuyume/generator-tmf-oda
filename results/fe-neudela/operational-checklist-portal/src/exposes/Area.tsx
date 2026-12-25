import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/area'), {
  pageName: 'Area',
});
