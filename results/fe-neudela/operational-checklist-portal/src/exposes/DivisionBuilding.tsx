import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/division-building'), {
  pageName: 'DivisionBuilding',
});
