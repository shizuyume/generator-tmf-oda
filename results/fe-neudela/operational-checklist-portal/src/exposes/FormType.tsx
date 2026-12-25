import { createProtectedPage } from '../federation/createProtectedPage';

export default createProtectedPage(() => import('../pages/form-type'), {
  pageName: 'FormType',
});
