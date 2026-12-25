import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/digital-signature'), {
  pageName: 'DigitalSignature',
});
