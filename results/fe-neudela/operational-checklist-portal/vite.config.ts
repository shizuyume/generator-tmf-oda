import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { federation } from '@module-federation/vite';
import { mockApi } from './mock/mockApi.ts';
import { MOCK } from './mock/seed.ts';
import { layoutYaml } from './tools/layoutYaml.ts';

// A full app that is also a Module Federation remote: `operational_checklist_portal` serves remoteEntry.js (and
// mf-manifest.json) exposing every page of src/exposes; react, react-dom and neudela are shared
// singletons, so a host that already has them provides its copy. The async bootstrap in
// src/index.tsx is where the federation runtime negotiates those shares before the app starts.
//
// `npm run dev`      → /tmf-api is proxied to the backend (API_PROXY_TARGET).
// `npm run dev:mock` → /tmf-api and /mock-lookup-api are served in-memory by mock/mockApi.ts (data: mock/seed.ts).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const useMock = mode === 'mock';

  return {
    // where the app lives on its host, with a slash at both ends (deploy/README.md)
    base: env.BASE_PATH || '/',
    plugins: [
      react(),
      layoutYaml(),
      federation({
        name: 'operational_checklist_portal',
        filename: 'remoteEntry.js',
        manifest: true,
        exposes: {
          './OperationalDomain': './src/exposes/OperationalDomain.tsx',
          './FormType': './src/exposes/FormType.tsx',
          './WorkType': './src/exposes/WorkType.tsx',
          './Division': './src/exposes/Division.tsx',
          './Building': './src/exposes/Building.tsx',
          './Floor': './src/exposes/Floor.tsx',
          './Area': './src/exposes/Area.tsx',
          './DivisionBuilding': './src/exposes/DivisionBuilding.tsx',
          './User': './src/exposes/User.tsx',
          './Role': './src/exposes/Role.tsx',
          './Permission': './src/exposes/Permission.tsx',
          './RolePermission': './src/exposes/RolePermission.tsx',
          './UserAccessMapping': './src/exposes/UserAccessMapping.tsx',
          './UserAccessDomain': './src/exposes/UserAccessDomain.tsx',
          './UserAssignment': './src/exposes/UserAssignment.tsx',
          './UserGroup': './src/exposes/UserGroup.tsx',
          './UserGroupMember': './src/exposes/UserGroupMember.tsx',
          './AccessReview': './src/exposes/AccessReview.tsx',
          './AccessReviewItem': './src/exposes/AccessReviewItem.tsx',
          './ChecklistTemplate': './src/exposes/ChecklistTemplate.tsx',
          './TemplateVersion': './src/exposes/TemplateVersion.tsx',
          './TemplateAssignment': './src/exposes/TemplateAssignment.tsx',
          './TemplateAssignmentTarget': './src/exposes/TemplateAssignmentTarget.tsx',
          './TemplateAssignmentAssignee': './src/exposes/TemplateAssignmentAssignee.tsx',
          './Checklist': './src/exposes/Checklist.tsx',
          './StatusHistory': './src/exposes/StatusHistory.tsx',
          './ChecklistSubmission': './src/exposes/ChecklistSubmission.tsx',
          './ChecklistAnswer': './src/exposes/ChecklistAnswer.tsx',
          './ChecklistAttachment': './src/exposes/ChecklistAttachment.tsx',
          './DigitalSignature': './src/exposes/DigitalSignature.tsx',
          './Verification': './src/exposes/Verification.tsx',
          './NotificationRule': './src/exposes/NotificationRule.tsx',
          './Notification': './src/exposes/Notification.tsx',
          './AppConfiguration': './src/exposes/AppConfiguration.tsx',
          './AuditLog': './src/exposes/AuditLog.tsx',
        },
        shared: {
          react: { singleton: true, requiredVersion: '19.2.5' },
          'react-dom': { singleton: true, requiredVersion: '19.2.5' },
          neudela: { singleton: true, requiredVersion: '0.2.0' },
        },
        dts: false,
      }),
      ...(useMock ? [mockApi(MOCK)] : []),
    ],
    // the federation runtime uses top-level await
    build: { target: 'esnext' },
    server: {
      port: 4720,
      strictPort: true,
      // a host on another origin loads remoteEntry.js and the exposed chunks
      cors: true,
      proxy: useMock
        ? undefined
        : {
            '/tmf-api': {
              target: env.API_PROXY_TARGET || 'http://localhost:3720',
              // as the browser sent it: the service compares Host with the page a request comes from
              changeOrigin: false,
              // the key of the backend stays here: only names starting with VITE_ reach the browser
              headers: env.API_KEY ? { 'X-API-Key': env.API_KEY } : undefined,
            },
          },
    },
    preview: {
      port: 4720,
      strictPort: true,
      cors: true,
    },
  };
});
