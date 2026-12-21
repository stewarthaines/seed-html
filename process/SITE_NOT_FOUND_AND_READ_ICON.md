# Site not-found page and READ.html's icon

Status: draft, 2026-12-21; reviewed (Fable) the same day and revised; both fixes tried locally with `wrangler pages dev` (see Checking locally). Nothing built in the repo yet.

## What is wrong

The author noticed the hosted READ.html opening slowly while testing the remoteStorage destination, with a favicon request loading the whole app.

READ.html names no icon in its `<head>`, so the browser asks for `/favicon.ico`. readitinabook.com has no such file, and the Pages project has no `404.html`, so Cloudflare Pages treats the site as a single-page app and answers every unknown path with the root document, the SEED.html editor (1.38 MB, 392 KB gzipped on the wire), with status 200 and `Cache-Control: public, max-age=14400, must-revalidate`.

Measured against the live site on 2026-12-21:

- `/favicon.ico`: 200, `text/html`, 1,383,530 bytes.
- `/apple-touch-icon.png` and `/apple-touch-icon-precomposed.png` (asked for by Safari): the same.
- `/robots.txt` and `/nonexistent-xyz`: the same.
- `/READ.html`: 200, 239,154 bytes (82 KB gzipped), as expected.
- `/SEED` and `/READ` (no extension): the editor, 200. `/READ` showing the editor is already a bug.

So a READ.html visit can download the editor, about five times the size of the reader, beside the book. The favicon fetch starts late and at low priority, so it does not block the page, but it competes with the book's download, and since the body is not an image the browser keeps no icon from it. The reader's worker (`src/pwa/read-sw-template.js`) precaches only the page, its manifest and two icons, so it does not help.

This is the same fallback that `functions/READ.html/[[path]].ts` already answers with a plain 404 for paths under `/READ.html/` (`docs/DEPLOYMENT.md`); the cause is site-wide.

Step 0, measured by the author on 2026-12-21 (Firefox 161, a reload of `READ.html?book=` for a book already in the library, `/favicon.ico` blocked): the favicon is not the cause of the slowness. The page came from the reader's worker (transfer size 0, first byte 134 ms) and first painted at 249 ms, but the library's first cover painted at 2,925 ms (Cloudflare's beacon: largest contentful paint, 2,791 ms of it render delay on an already-decoded image). The catalog update checks and the book's first chapter both started about 2.85–2.97 s in, together, and both begin only after the reader's first read of its book list from IndexedDB (`readhtml-storage`, store `books`). So about 2.7 s passes inside READ.html between first paint and that first storage read resolving, before any network request for the book. Whether the main thread is busy or idle waiting on storage (IndexedDB open, or Firefox initialising the origin's storage, which holds the library's books in OPFS) is not yet known: a Firefox performance profile of one reload would tell. That is a read-html matter, tracked separately; the two fixes here still stand on their own, since every unknown path downloads the editor.

SEED.html itself is not affected by the favicon request: its `index.html` carries its icons inline as `data:` URIs. Any other unknown path, a mistyped link or a crawler's request, gets the editor too.

## Fix 1: a not-found page

Add `public/404.html`, which the build copies to `dist/404.html`. With a top-level `404.html` present, Pages stops treating the project as a single-page app: an unknown path gets that page with status 404.

The page is small and plain: the site name, one sentence saying the page was not found, and links to SEED.html (`/SEED.html`) and READ.html (`/READ.html`). Inline styles only, no scripts, no external requests (a 404 page that asks for a stylesheet or an icon would itself need them to exist). It names an icon inline, as `index.html` does, so a browser showing it asks for no `/favicon.ico`. English only, like the other static pages outside the app.

Nothing depends on the fallback today:

- The app never changes its path: chapter and view history use state-only `pushState` (`src/App.svelte`), and `/`, `/index.html` and `/SEED.html` are real (the `/` redirect and `/SEED.html` are Functions, which run before asset routing).
- `/READ.html` and everything under it are owned by its Function.
- `/docs/`, `/vocab/`, `/plugins/…`, `/extensions/…`, `/read/…`, `/icons/…`, the workers and the manifests are real files in `dist/`.
- `/dav` is a Function.

What changes for visitors: a shared link to a path that never existed now says so instead of opening the editor. That is the intent. Two paths that work by accident today get explicit redirects instead, so they keep working: `/SEED` to `/SEED.html` and `/READ` to `/READ.html` (301), in a new `public/_redirects`. Paths under `/docs/` that do not exist get the root 404 page too; the docs site has no 404 page of its own.

The editor's worker (`src/pwa/sw-template.js`) caches same-origin responses only when they are `ok`, so a 404 is not cached. Copies of the editor it has already cached under unknown URLs stay until the next deploy's worker replaces its cache (`seed-shell-<build>`); a 404 on revalidation does not evict them within one version. The browser's HTTP cache holds a bogus `/favicon.ico` for up to four hours.

## Fix 2: READ.html's icon, supplied by the site

read-html deliberately ships no icon: its bootstrap (§3.8) rules out any mark of its own, and `docs/PWA_MANIFEST.md` leaves icons to the host, warning against links that would dangle in `file://` copies. So the fix belongs here, not in read-html.

`functions/READ.html/[[path]].ts` already fetches the vendored reader and adds a header. For a page navigation only, it also inserts `<link rel="icon" href="/icons/read-192.png" type="image/png">` into the `<head>`, using `HTMLRewriter`, the Workers runtime's streaming HTML rewriter (a parser, as the house rule asks; the runtime has no `DOMParser`). It does so only when the response is a 200 HTML page. The icon is the plain glyph this site already serves for the reader's manifest, and the reader's worker already precaches it, so the installed reader has it offline.

Navigation only, because the same Function also answers "Package as READ.html": `src/lib/reader/package-as-read.ts` fetches `read/READ.html`, which `functions/read/READ.html.ts` redirects (301) to `/READ.html`. A link inserted there would ride into every packaged book and dangle on `file://` and on other hosts, which `PWA_MANIFEST.md` warns against. The test is `Sec-Fetch-Mode: navigate` (sent by the reader worker's network-first navigation fetch too, since it passes the navigation request on). A browser that sends no `Sec-Fetch-Mode` gets no link, the safe side: no icon rather than a link in a packaged book.

Consequences:

- The reader worker's precache (`cache: 'reload'`, not a navigation) stores the page without the link; the first online navigation replaces it with the page that has it. Existing installs pick it up the same way, since the worker's version hashes the reader and worker sources, not the Function.
- The dev server's `/READ.html` middleware is left alone: dev shows no icon. Matching it would need a second implementation outside the Workers runtime.
- There are no unit tests for Pages Functions (vitest has no `HTMLRewriter` and no workers pool). It is checked locally with `wrangler pages dev` instead (below).
- A copy saved from the browser with Save As carries the link; from `file://` it dangles silently.

## Not doing

- A real `/favicon.ico` at the root. With fix 1 a page without an icon link gets a small 404; with fix 2 the reader names its own. Revisit if a page needs one.
- Any change in read-html.

## Checking locally

`npx wrangler pages dev dist --compatibility-date=2026-05-01` runs the built site with its Functions, `_headers` and Pages' asset routing, including the single-page fallback. The date is needed because the installed runtime (wrangler 4.86.0) supports dates up to 2026-05-03 and refuses today's default.

Tried on 2026-12-21 against a copy of the current build in the scratchpad (not `dist/`), with a one-line `404.html` added and the navigation-only `HTMLRewriter` insert in a copy of the Function:

- Without `404.html`, the local server reproduces the live fault: `/favicon.ico`, `/SEED` and `/nonexistent-xyz` return the editor, 200, 1,383,530 bytes.
- With it: `/favicon.ico`, `/apple-touch-icon.png`, `/SEED`, `/nonexistent-xyz` and `/docs/nope` return 404 and the small page; `/`, `/SEED.html`, `/docs/`, `/vocab/`, `/icons/read-192.png`, the `/READ.html/x` 404 and the `/read/READ.html` 301 are unchanged.
- `/READ.html` with `Sec-Fetch-Mode: navigate` carries one `<link rel="icon" href="/icons/read-192.png" type="image/png">`; a plain request carries none, and neither does the packager's path (`/read/READ.html` followed with `Sec-Fetch-Mode: cors`).

## Steps

0. **Measure first** (the author, on a warm second visit to a `?book=` link, DevTools open): block `/favicon.ico` with request blocking and compare the time until the book shows, unthrottled and on Fast 3G; note whether the document comes "(ServiceWorker)", when the favicon request starts relative to the book's, and the script evaluation time. If the favicon is not the main cost, fix 1 is still worth doing, and the slowness gets its own investigation.
1. `public/404.html`; `public/_redirects` with `/SEED` and `/READ`; a note in `docs/DEPLOYMENT.md` beside the `/READ.html/` 404 paragraph; fix the stale `public/_redirects` mention in `src/pwa/sw-template.js` (line 27) while there.
2. The navigation-only icon link in `functions/READ.html/[[path]].ts`.
3. With `wrangler pages dev` on a fresh build, then after deploy: the unknown paths return 404 and a small page; `/SEED` and `/READ` redirect; `/READ.html` opened in a tab carries the icon link, and `curl` of it (no `Sec-Fetch-Mode`) does not; Package as READ.html produces a file without the link; a READ.html visit makes no `/favicon.ico` request; `/docs/`, `/vocab/`, `/SEED.html`, a plugin page and Read from Publish still work.

One branch, two commits; merge when `npm run validate` passes.
