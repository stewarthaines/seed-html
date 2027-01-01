# SEED.html Deployment Guide

This guide covers building and deploying SEED.html for various distribution methods.

## Table of Contents

1. [Building for Production](#building-for-production)
2. [Web Server Deployment](#web-server-deployment)
3. [Docs Site](#docs-site)
4. [Standalone Distribution](#standalone-distribution)
5. [npm Package](#npm-package)
6. [EPUB Embedding](#epub-embedding)
7. [Version Management](#version-management)
8. [Security Considerations](#security-considerations)

## Building for Production

### Prerequisites

- Node.js 20+ installed
- All dependencies installed (`npm install`)
- All tests passing (`npm test`)

### Production Build

```bash
# Run quality checks first
npm run check && npm run lint && npm test

# Create production build
npm run build
```

This creates a single `index.html` file in the `dist/` directory with:

- All JavaScript and CSS inlined
- Assets encoded as data URLs
- Optimized and minified code
- Source maps excluded

### Build Verification

```bash
# Preview the production build
npm run preview

# Test in browser at http://localhost:4173
```

### Build Output

The build produces:

- `dist/index.html` - Single file application (~1MB)
- All external dependencies bundled
- No additional files required

## Web Server Deployment

### Basic Requirements

- HTTPS strongly recommended (required for OPFS)
- Modern web server (nginx, Apache, Caddy, etc.)
- Proper MIME types configured

### Server Configuration

#### Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name seedhtml.example.com;

    # SSL configuration
    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    root /var/www/seed-html;

    location / {
        try_files $uri /index.html;
    }

    # Ensure proper MIME type
    location ~ \.html$ {
        add_header Content-Type "text/html; charset=utf-8";

        # Security headers
        add_header X-Frame-Options "SAMEORIGIN";
        add_header X-Content-Type-Options "nosniff";
        add_header Referrer-Policy "same-origin";
    }

    # Enable compression
    gzip on;
    gzip_types text/html application/javascript text/css;
}
```

#### Apache

```apache
<VirtualHost *:443>
    ServerName seedhtml.example.com
    DocumentRoot /var/www/seed-html

    # SSL configuration
    SSLEngine on
    SSLCertificateFile /path/to/cert.pem
    SSLCertificateKeyFile /path/to/key.pem

    # Serve index.html as default
    DirectoryIndex index.html

    # Security headers
    Header set X-Frame-Options "SAMEORIGIN"
    Header set X-Content-Type-Options "nosniff"
    Header set Referrer-Policy "same-origin"

    # Enable compression
    <IfModule mod_deflate.c>
        AddOutputFilterByType DEFLATE text/html
    </IfModule>
</VirtualHost>
```

### CDN Deployment

For global distribution:

1. Upload `dist/index.html` to CDN origin
2. Configure caching headers:
   ```
   Cache-Control: public, max-age=3600
   ```
3. Enable compression at CDN level
4. Set up custom domain with SSL

### GitHub Pages

For simple hosting:

```bash
# Build the project
npm run build

# Copy to docs folder (GitHub Pages default)
mkdir -p docs
cp dist/index.html docs/index.html

# Commit and push
git add docs/index.html
git commit -m "Deploy SEED.html"
git push
```

Enable GitHub Pages in repository settings.

### Cloudflare Pages (with the WebDAV proxy)

Cloudflare Pages serves the static build **and** runs the same-origin WebDAV
proxy used by the publish-to-remote plugin, so it's the recommended host when
you need WebDAV uploads to servers that don't (or can't) send CORS headers.

**Project settings:**

- **Build command:** `npm run build:i18n && npm run build:plugins`
  (the main app builds first into `dist/`; `build:plugins` then assembles
  `dist/plugins/`).
- **Output directory:** `dist`
- **Functions:** none to configure — Cloudflare auto-detects the `functions/`
  directory at the repo root and deploys `functions/dav.ts` to the `/dav` route
  on the same domain. Functions take precedence over static assets, so `/dav`
  is never shadowed by the SPA fallback.

**The two service workers:** the build emits `dist/sw.js`, SEED.html's
offline worker (scope `/`, versioned per build), and `dist/READ.sw.js`, the
reader's (scope `/READ.html`, versioned by a hash of the vendored reader and
its own sources, so editor releases don't reinstall it). Each serves its own
book route: `/__book/…` for the editor's preview, `/READ.html/__book/…` for
the reader. Both are built from `src/pwa/` (`worker-build.js` inlines the
shared `book-relay.js`); see `process/READ_OFFLINE_WORKER.md`.

**`functions/READ.html/[[path]].ts`** answers every path under `/READ.html/`
with a plain 404. Without it Pages' not-found fallback serves the SEED.html
app with a 200, so a reader book frame that reached the network (no worker in
control, a hard reload) would load the whole editor. For a page navigation
(`Sec-Fetch-Mode: navigate`) it also inserts the reader's icon link
(`/icons/read-192.png`) into the page's `<head>`; other fetches, such as
Package as READ.html, get the file unchanged, so no link rides into a
packaged book.

**Not-found page:** `public/404.html` is copied to `dist/404.html`. Its
presence turns off Pages' single-page-app fallback, so an unknown path gets
that small page with a 404 instead of the editor with a 200 (a browser's
`/favicon.ico` request used to download the whole editor). Nothing relies on
the fallback; `/SEED` and `/READ`, which used to reach the editor by accident,
redirect to their `.html` pages in `public/_redirects`.

**The WebDAV proxy (`functions/dav.ts`, route `/dav`):** the plugin POSTs to
`/dav` (same origin → no CORS) and the Function re-issues the real WebDAV
request server-to-server. Targets are validated by
`functions/_shared/dav-proxy-core.ts` — **https only**, private/loopback/
link-local/metadata hosts rejected. Credentials (the Basic-auth header) pass
through the Function in memory only; they are never stored or logged.

**Optional env var** — `DAV_PROXY_ALLOWED_HOSTS`: a comma-separated list of host
suffixes (e.g. `nextcloud.example.com, dav.example.org`). When set, the proxy
will only forward to matching hosts — recommended for any public/multi-user
deployment. When unset, the built-in guards above apply but any public host is
allowed.

**Staging** is a Pages project of its own, built by Cloudflare from GitHub's
`staging` branch: see [CLOUD_WORKFLOW.md](CLOUD_WORKFLOW.md).

**Deploying:** Cloudflare's one-click Git integration supports GitHub/GitLab
only, and Codeberg's action runners proved too rarely available for
push-triggered deploys (the workflow in `.forgejo/workflows/deploy.yml` is
manual-trigger only). Production deploys run locally via Wrangler:

```bash
npm run build:i18n && npm run build:plugins && npm run deploy
```

> The proxy only exists on a Functions-capable host (Cloudflare Pages, Netlify,
> Vercel). On plain static hosts (GitHub Pages, Codeberg Pages) there is no
> `/dav` route; the plugin's capability probe detects this and defaults the
> per-remote "Route through the app's proxy" toggle **off**, so WebDAV there
> falls back to direct requests (which require server-side CORS). The proxy is
> also unavailable in the standalone single-file and Active-EPUB (`file://`)
> modes.

## Docs Site

The books in `docs/user/` registered in `BOOKS` (`docs/site/lib/books.js`) are published as web pages under `/docs/<language>/<book>/`, built from their chapter files by Eleventy through the app's own djot and markdown-it transforms (design: `process/DOCS_SITE.md`).

- `npm run build:docs` writes `dist/docs/` and its Pagefind search index; `npm run dev:docs` serves it at http://localhost:8080/docs/ with live reload, building into its own `dist-docs-dev/` so a running dev server and a build or validate never write the same files.
- The docs build also writes the release feed, `dist/releases.xml`, from the newest releases in `CHANGELOG.md` (design: `process/RELEASE_FEED.md`). It fails when a release heading is malformed, a published release has no list items, or the newest release is not the `package.json` version, so cut the changelog section with the version bump. Push to Codeberg before deploying: feed entries link to the changelog on the GitHub mirror.
- `npm run check:docs` builds and checks internal links, anchors and image alt text; `npm run validate` runs it.
- `npm run deploy` builds the docs before uploading, so every production deploy ships docs matching the app. `vite build` empties `dist/`, so the docs build always runs after the app build — `deploy` takes care of that.
- Preview without touching production: `npm run build && npm run build:docs && npx wrangler pages deploy dist --project-name readitinabook --branch docs-site`, then `https://docs-site.readitinabook.pages.dev/docs/`.

## Standalone Distribution

### Preparing for Download

1. **Build with Download Features**

   ```bash
   npm run build
   ```

2. **Create Download Package**
   ```bash
   # Create a ZIP with documentation
   mkdir SEED-download
   cp dist/index.html SEED-download/SEED.html
   cp USER_GUIDE.md SEED-download/README.txt
   cp LICENSE.txt SEED-download/
   zip -r SEED-standalone.zip SEED-download/
   ```

### Download Instructions Template

Create a `DOWNLOAD_README.txt`:

```text
SEED.html - Standalone EPUB Editor

To use:
1. Save SEED.html to your computer
2. Double-click to open in your web browser
3. Bookmark for easy access

Works offline after first use.
See README.txt for full user guide.
```

### Self-Download Feature

The application includes a self-download feature:

- Users can download their own copy from the web version
- Accessed via File → Download Editor
- Includes current version with all updates

## npm Package

[`seed-html`](https://www.npmjs.com/package/seed-html) serves the **full deployed app** — the extensions and plugins catalogs, locales, and the service worker, which the single-file download cannot carry — from a local server with one command:

```bash
npx seed-html                           # serve + open the browser (default port 8417)
npx seed-html --port 9000 --no-open
npx seed-html bridge                    # the agent bridge (MCP over stdio), for e.g.:
                                        #   claude mcp add seed-bridge -- npx -y seed-html bridge
```

The former scoped name `@stewarthaines/seed-html` is a frozen compatibility shim (`npm-package/scoped-shim/`, published once as v1.0.0): its bin installs the latest `seed-html` via a `*` dependency and delegates to it, so the old command keeps working without ever being republished. Releases ship under `seed-html` only.

localhost is a secure context, so OPFS project storage, the PWA behavior, and the http-only preview devices all work as on the hosted site. Projects are stored by the browser **per address** (port included). Because the app is served from localhost, the **Allow agent assistance** button appears in the sidebar (it is hidden on the hosted site): clicking it pairs the tab with a running `seed-html bridge`, granting the connected agent read access to the open project, with writes gated by in-app review dialogs. The bridge only accepts tabs from localhost origins. Not included: the WebDAV publish proxy (a Cloudflare function) — remote publishing needs the hosted app.

### Package source and publishing

The package lives in [`npm-package/`](../npm-package/): a zero-dependency static server (`lib/serve.mjs`), a dispatcher bin (`bin/seed-html.mjs`), and a `prepack` hook (`sync-assets.mjs`) that stages the repo's built `dist/`, the agent bridge (`scripts/agent-bridge.mjs` + `docs/AGENT_AUTHORING.md`, relative layout preserved), and syncs the version from the root `package.json`. Only those source files are committed; the staged payload is gitignored.

To publish a release (after the normal deploy build, as the same person who ran it):

```bash
npm run build:i18n && npm run build:plugins   # the payload the package stages
cd npm-package
npm publish                                   # OTP prompt (2FA)
npm publish --dry-run                         # optional: stage + pack without uploading
```

`prepack` stages the payload and version-syncs from the root `package.json`, so the published version always matches the app it carries; publish once per released version (npm refuses a same-version republish). Commit the synced `npm-package/package.json` with the release. The scoped shim never takes part in releases.

## EPUB Embedding

### Creating Active EPUBs

To embed SEED.html in an EPUB:

1. **Prepare the EPUB Structure**

   ```
   EPUB/
   ├── mimetype
   ├── META-INF/
   │   └── container.xml
   └── OEBPS/
   │   ├── content.opf
   |   └── [...]
   ├── SEED.html
   └── SOURCE/
   ```

2. **Include Extraction Instructions**

   Create `OEBPS/EXTRACT_EDITOR.txt`:

   ```text
   To extract the SEED.html editor:

   1. Rename this .epub file to .zip
   2. Extract the ZIP file
   3. Find SEED.html
   4. Copy to your desired location
   5. Open in a web browser to edit EPUBs
   ```

3. **Package the EPUB**
   ```bash
   cd EPUB/
   zip -0 -X ../book-with-editor.epub mimetype
   zip -r ../book-with-editor.epub * -x mimetype
   ```

### Automation Script

Create `scripts/embed-editor.js`:

```javascript
import { promises as fs } from 'fs';
import { join } from 'path';

async function embedEditor(epubPath, editorPath) {
  // Implementation for automated embedding
  // See EPUB_EMBEDDING.md for details
}
```

## Version Management

### Version Tracking

1. **Update Version in package.json**

   ```json
   {
     "version": "1.2.3"
   }
   ```

2. **Build with Version**

   ```bash
   npm run build
   ```

   For a release, run `npm run metrics` instead: it runs validate and every build (app, plugins, docs), appends that release's durations, sizes, test counts, coverage and translation counts to `metrics.jsonl`, and prints what changed since the previous release. Commit the line with the release.

3. **Version Identification**
   - Version embedded in HTML meta tag
   - Accessible via Help → About
   - Shown in browser console on load

### Update Strategy

For web deployment:

1. Deploy new version to server
2. Users get update on next visit
3. Cache busting handled by build

For standalone/embedded:

- Users must manually download updates
- Include version check feature
- Provide update notifications

### Backwards Compatibility

- Maintain workspace format compatibility
- Migration for breaking changes
- Version detection in storage

## Security Considerations

### Content Security Policy

For web deployment, configure CSP headers:

```
Content-Security-Policy:
    default-src 'self';
    script-src 'self' 'unsafe-inline' 'unsafe-eval';
    style-src 'self' 'unsafe-inline';
    img-src 'self' data: blob:;
    connect-src 'self';
    frame-src 'none';
```

Note: `unsafe-eval` required for transform scripts.

### CORS Configuration

If serving from CDN:

```
Access-Control-Allow-Origin: https://yourdomain.com
Access-Control-Allow-Methods: GET, HEAD
```

### File System Access

- OPFS provides origin-isolated storage
- No access to user's file system
- Sandbox security model

### Transform Script Security

- Scripts run in isolated context
- Limited API access
- User must explicitly install extensions

## Monitoring and Analytics

### Error Tracking

Consider client-side error tracking:

- Sentry for error monitoring
- Custom error reporting endpoint
- Privacy-respecting analytics

### Performance Monitoring

- Core Web Vitals tracking
- Loading time metrics
- Storage usage statistics

### Usage Analytics (Optional)

If implementing analytics:

- Respect user privacy
- Make it opt-in
- Document data collection

## Deployment Checklist

Before deploying:

- [ ] Run full test suite
- [ ] Verify zero TypeScript errors
- [ ] Test production build locally
- [ ] Update version number
- [ ] Review security headers
- [ ] Test in target browsers
- [ ] Verify offline functionality
- [ ] Check file size (~1MB expected)
- [ ] Update documentation
- [ ] Prepare download packages

## Troubleshooting

### Build Failures

- Clear `node_modules` and reinstall
- Check Node.js version (18+ required)
- Verify no local modifications

### Deployment Issues

- Verify HTTPS configuration
- Check MIME types
- Test CORS if using CDN
- Confirm compression enabled

### Browser Issues

- Test in private/incognito mode
- Clear browser storage
- Check browser console for errors
- Verify browser compatibility

For additional deployment support, see project documentation or contact the maintainer.
