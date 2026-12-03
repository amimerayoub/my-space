# Deploying emu

emu is a static build. There is no server, no database and no API — the only
runtime requirement is HTTPS (service workers, IndexedDB persistence and
`crypto.subtle` all need a secure context).

## Build

```bash
npm ci
npm run icons     # regenerates public/icons/*.png and og.png (no image deps)
npm run build     # typecheck + vite build -> dist/
```

`dist/` is the deliverable. `public/_headers` carries the caching and security
headers used by Cloudflare Pages and Netlify; the important pair is
`/index.html` → `no-cache` and `/assets/*` → `immutable`, so a new release
reaches every device on the next navigation while hashed chunks stay cached.

## Cloudflare Pages (what emu.amimer.art uses)

```bash
npx wrangler pages deploy dist --project-name=emu
```
Build command `npm run build`, output directory `dist`, and the CI workflow in
`.github/workflows/ci.yml` does this on every push to `main` once
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are stored as secrets.

## Netlify / Vercel / plain nginx

* Netlify: build `npm run build`, publish `dist` — `_headers` is read natively.
* Vercel: framework preset **Vite**, output `dist`.
* nginx:

```nginx
server {
  listen 443 ssl http2;
  server_name emu.amimer.art;
  root /var/www/emu;
  index index.html;

  location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }
  location = /sw.js   { add_header Cache-Control "no-cache"; }
  location = /index.html { add_header Cache-Control "no-cache"; }

  # SPA: every unknown path is the same desktop
  location / { try_files $uri $uri/ /index.html; }

  add_header X-Content-Type-Options nosniff;
  add_header Referrer-Policy strict-origin-when-cross-origin;
}
```

## DNS

Add an `AAAA`/`A` record (or a `CNAME` to the Pages hostname) for
`emu.amimer.art`, then enable the host's TLS. If the apex domain is the
portfolio, keep emu on the subdomain and let the Portfolio app iframe it — the
same-origin rule does not apply between subdomains, so set
`Cross-Origin-Embedder-Policy` only if you also proxy the frames you embed.

## What to check after a deploy

1. Hard reload → the desktop boots and the tour appears only on a fresh device.
2. DevTools → Application → Service Workers: `emu-v1` activated; Storage
   shows the `emu` IndexedDB database; "Persisted" ticked after Settings →
   Storage → keep data on this device.
3. Offline: DevTools → Network → Offline → reload → the desktop still boots.
4. Install: the browser's install prompt appears (standalone manifest).
5. Open `amimer.art` in the Browser app — sites that send
   `X-Frame-Options` are detected and offered as an external tab instead.

## Rollback

Every release is a new set of hashed chunks plus a new `index.html`; the service
worker's cache name (`emu-v1`) only needs bumping when the *caching strategy*
changes, because old caches are deleted on activate.
