# Running this app in production

The build (`npm ci && npm run build`) is a folder of static files. `nginx.conf` serves it,
`Dockerfile` makes an image of both.

## One host name for the app and its service

People sign in with the service itself, so no gateway is needed. `nginx.conf` answers with the app, and
passes `/tmf-api/*` on to the service.

1. **Name the service** in `upstream service` at the top of `nginx.conf`. As written it is the Kubernetes
   service of the generated manifest.
2. **Use https.** The session cookie only travels over https (`SESSION_COOKIE_SECURE` of the service). TLS ends
   at whatever stands in front of this web server, which also adds `Strict-Transport-Security`.
3. **Pass `Host` on unchanged**, everywhere between the browser and the service: a change that comes
   from the page of another host is refused (403 `cross-site`).
4. **Tell clients apart:** `TRUSTED_PROXIES` of the service names this web server. Without it everybody
   counts as one caller, and one of them can use up what all of them may ask.
5. **Photos:** `client_max_body_size` stays a little above `FILE_MAX_BYTES` of the service.

## Settings

| Setting | When | Meaning |
|---|---|---|
| `BASE_PATH` | build | where the app lives, with a slash at both ends: `/catalog/`. Default `/` |
| `VITE_*_BASE_URL` | build | an API of another origin that relations are read from. Add it to `connect-src` in `nginx.conf` too |

A `theme.font` other than Inter comes from Google Fonts, which the security policy of
`nginx.conf` does not allow: name both hosts there, or better put the font files in `public/fonts`
and write `font: { name: Acme Sans, stylesheet: /fonts/acme.css }`.

Never put a key in a name that starts with `VITE_`: it would end up in the browser.

At a sub-path the files belong in a folder of that name (`html/catalog/`), and `set $base` in
`nginx.conf` says so; the `Dockerfile` does both.

## A new version

- Copy the new `assets/` next to the old one before replacing `index.html`, or replace the
  container. Someone with the old version open gets the new one with the next page they open.
- `index.html`, `remoteEntry.js` and `mf-manifest.json` must not be cached; `nginx.conf` sees to it.
