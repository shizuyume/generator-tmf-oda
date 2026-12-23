import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('hub', base);

// TMF736 event hub subscriptions (Hub): list, create dialog, remove — from config.ts.
export default function HubPage() {
  return <ResourcePage config={config} />;
}
