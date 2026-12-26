import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('hireRequest', base);

// Hire request: list, form and record page, from config.ts.
export default function HireRequestPage() {
  return <ResourcePage config={config} />;
}
