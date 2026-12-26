import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { federation } from '@module-federation/vite';
import { mockApi } from './mock/mockApi.ts';
import { MOCK } from './mock/seed.ts';
import { layoutYaml } from './tools/layoutYaml.ts';

// A full app that is also a Module Federation remote: `jahra_talent_management_portal` serves remoteEntry.js (and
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
        name: 'jahra_talent_management_portal',
        filename: 'remoteEntry.js',
        manifest: true,
        exposes: {
          './Department': './src/exposes/Department.tsx',
          './User': './src/exposes/User.tsx',
          './Role': './src/exposes/Role.tsx',
          './Menu': './src/exposes/Menu.tsx',
          './RoleMenuPermission': './src/exposes/RoleMenuPermission.tsx',
          './UserRole': './src/exposes/UserRole.tsx',
          './ClientRegistration': './src/exposes/ClientRegistration.tsx',
          './ClientCompany': './src/exposes/ClientCompany.tsx',
          './TalentProfile': './src/exposes/TalentProfile.tsx',
          './Favorite': './src/exposes/Favorite.tsx',
          './HireRequest': './src/exposes/HireRequest.tsx',
          './ClientTalentAssignment': './src/exposes/ClientTalentAssignment.tsx',
          './WorkShift': './src/exposes/WorkShift.tsx',
          './ShiftAssignment': './src/exposes/ShiftAssignment.tsx',
          './Attendance': './src/exposes/Attendance.tsx',
          './LeaveQuota': './src/exposes/LeaveQuota.tsx',
          './Request': './src/exposes/Request.tsx',
          './RequestHistory': './src/exposes/RequestHistory.tsx',
          './WeeklyReport': './src/exposes/WeeklyReport.tsx',
          './Assessment': './src/exposes/Assessment.tsx',
          './CalendarEvent': './src/exposes/CalendarEvent.tsx',
          './Notification': './src/exposes/Notification.tsx',
          './ExportJob': './src/exposes/ExportJob.tsx',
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
      port: 4740,
      strictPort: true,
      // a host on another origin loads remoteEntry.js and the exposed chunks
      cors: true,
      proxy: useMock
        ? undefined
        : {
            '/tmf-api': {
              target: env.API_PROXY_TARGET || 'http://localhost:3740',
              // as the browser sent it: the service compares Host with the page a request comes from
              changeOrigin: false,
              // the key of the backend stays here: only names starting with VITE_ reach the browser
              headers: env.API_KEY ? { 'X-API-Key': env.API_KEY } : undefined,
            },
          },
    },
    preview: {
      port: 4740,
      strictPort: true,
      cors: true,
    },
  };
});
