// deploy.mjs — what serves an app whose service signs people in itself. No gateway stands in front of it, so its
// web server also passes requests on to the service. The rest is as in template/files/deploy.
import fs from 'node:fs';
import path from 'node:path';
import { NEUDELA_TEMPLATE_DIR } from './loadSpec.mjs';

const read = (name) => fs.readFileSync(path.join(NEUDELA_TEMPLATE_DIR, 'files', 'deploy', name), 'utf8').replaceAll('\r\n', '\n');

function replaced(text, changes) {
  for (const [from, to] of changes) {
    if (text.split(from).length !== 2) throw new Error(`template/files/deploy no longer says once: ${from.trim().split('\n')[0]}`);
    text = text.replace(from, () => to);
  }
  return text;
}

const nginx = (service) => replaced(read('nginx.conf'), [
  ['# deploy/README.md says what the gateway in front of it has to do.\n', '# Passes what is for the service on to it; deploy/README.md says what else that needs.\n'],
  ['map $uri $app_cache {\n', `# Where the service is: here the one of its Kubernetes manifest.
upstream service { server ${service}:80; }

map $uri $app_cache {
  ~^/tmf-api/      "";                                      # the service says so itself
`],
  ["img-src 'self' data:;", "img-src 'self' data: blob:;"],
  [`  # The API is the business of the gateway. Without this line a wrong route would answer
  # with index.html and look like a broken service.
  location /tmf-api/ { return 404; }
`, `  location ^~ /tmf-api/ {
    proxy_pass http://service;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    # as the browser sent it: the service compares it with the page a request comes from
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    client_max_body_size 6m;  # a little more than FILE_MAX_BYTES of the service
    proxy_read_timeout 75s;   # and than its UPLOAD_TIMEOUT
    # said above, for everything
    proxy_hide_header X-Content-Type-Options;
    proxy_hide_header X-Frame-Options;
    proxy_hide_header Referrer-Policy;
  }
`],
]);

const readme = () => {
  const text = read('README.md');
  const [from, to] = ['## What the gateway has to do\n', '## Settings\n'].map((h) => text.indexOf(h));
  if (from < 0 || to < from) throw new Error('template/files/deploy/README.md has other headings');
  return replaced(`${text.slice(0, from)}## One host name for the app and its service

People sign in with the service itself, so no gateway is needed. \`nginx.conf\` answers with the app, and
passes \`/tmf-api/*\` on to the service.

1. **Name the service** in \`upstream service\` at the top of \`nginx.conf\`. As written it is the Kubernetes
   service of the generated manifest.
2. **Use https.** The session cookie only travels over https (\`SESSION_COOKIE_SECURE\` of the service). TLS ends
   at whatever stands in front of this web server, which also adds \`Strict-Transport-Security\`.
3. **Pass \`Host\` on unchanged**, everywhere between the browser and the service: a change that comes
   from the page of another host is refused (403 \`cross-site\`).
4. **Tell clients apart:** \`TRUSTED_PROXIES\` of the service names this web server. Without it everybody
   counts as one caller, and one of them can use up what all of them may ask.
5. **Photos:** \`client_max_body_size\` stays a little above \`FILE_MAX_BYTES\` of the service.

${text.slice(to)}`, [['| `shell.account.signOut` in `spec/layout.yaml` | build | the address that ends the session at the gateway |\n', '']]);
};

/** The files of deploy/ that differ. */
export function deployFiles(spec) {
  if (!spec.app.api.session) return [];
  return [['deploy/nginx.conf', nginx(spec.app.environment.service)], ['deploy/README.md', readme()]];
}
