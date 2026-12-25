import ResourcePage from '../../resource/ResourcePage';
import { withLayout } from '../../layout';
import { config as base } from './config';

const config = withLayout('userGroupMember', base);

// Anggota kelompok: list, form and record page, from config.ts.
export default function UserGroupMemberPage() {
  return <ResourcePage config={config} />;
}
