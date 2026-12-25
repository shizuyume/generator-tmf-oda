import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/operational-domain'), {
  pageName: 'OperationalDomain',
});
