# Running this app in production

The build (`npm ci && npm run build`) is a folder of static files. `nginx.conf` serves it,
`Dockerfile` makes an image of both.

## What the gateway has to do

People sign in at the gateway. The app holds no key and never sees a password.

1. **Sign people in** before anything of the app is served.
2. **Send the token on.** `/tmf-api/*` goes to the service with `Authorization: Bearer <token>`;
   everything else goes to this app. Both under one host name.
3. **Answer `/tmf-api` with 401 once the session has ended**, not with a sign-in page or a
   redirect. The app then asks people to sign in again in another tab, and what they typed stays.

It is also the place for TLS and `Strict-Transport-Security`.

## Settings

| Setting | When | Meaning |
|---|---|---|
| `BASE_PATH` | build | where the app lives, with a slash at both ends: `/catalog/`. Default `/` |
| `VITE_*_BASE_URL` | build | an API of another origin that relations are read from. Add it to `connect-src` in `nginx.conf` too |
| `shell.account.signOut` in `spec/layout.yaml` | build | the address that ends the session at the gateway |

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
