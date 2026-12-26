import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/client-registration'), {
  pageName: 'ClientRegistration',
});
