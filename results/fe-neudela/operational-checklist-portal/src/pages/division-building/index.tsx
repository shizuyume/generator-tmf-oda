import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('divisionBuilding', base);

// Divisi per gedung: list, form and record page, from config.ts.
export default function DivisionBuildingPage() {
  return <ResourcePage config={config} />;
}
