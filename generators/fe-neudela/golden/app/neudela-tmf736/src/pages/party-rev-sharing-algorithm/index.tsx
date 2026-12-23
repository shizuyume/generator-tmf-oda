import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('partyRevSharingAlgorithm', base);

// TMF736 PartyRevSharingAlgorithm: list, create dialog and record page, from config.ts.
export default function PartyRevSharingAlgorithmPage() {
  return <ResourcePage config={config} />;
}
