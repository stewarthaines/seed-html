# READ.html offline: the reader's own service worker

Status: phase 1 released as read-html 0.16.0 (66be506, tag v0.16.0, not pushed) and vendored; phase 2 committed on SEED.html branch `reader-worker` and checked locally in Chromium under wrangler; phase 3 done (Chromium and Firefox locally, devices on a preview deploy); merged for release; reviewed by Fable 19 December 2026 and revised. Two repos: read-html (the reader) and SEED.html (the host at readitinabook.com).

## The problem

READ.html at readitinabook.com/READ.html installs as an app (the host serves `READ.webmanifest` and its icons) but does not open offline. Nothing on the reader's page registers a service worker; the only registration is SEED.html's `navigator.serviceWorker.register('/sw.js')` in `src/main.ts`.

Checked against production on 19 December 2026 in a fresh Chromium profile: opening only /READ.html leaves no registration, and an offline reload fails with `ERR_INTERNET_DISCONNECTED`. Opening /SEED.html first and then /READ.html puts the reader under SEED.html's root-scope worker, and an offline reload works.

So offline reading works only by accident, through the editor's worker, and even then it is fragile. `/READ.html` is not precached (the precache holds `/read/READ.html`, the template "package as READ" fetches), so it is cached only after an online visit under the worker. Every SEED.html deploy renames the cache and `activate` deletes the old one, so READ.html fails offline again until it is next opened online. The asset branch matches without `ignoreSearch`, so `/READ.html?book=…` is a separate cache entry.

The served-book route has the same accident. READ.html loads sections from `/__book/<id>/<path>` only when a worker controls the page (`isBookServingAvailable` in read-html's `src/lib/reader/book-server.ts`), and the only worker that answers that route is SEED.html's. A reader-only visitor never gets it.

## Decision

Readers will outnumber authors, so READ.html is expected to be the more common entry point. The reader gets its own worker, independent of the editor's: small, versioned with the vendored READ.html, and carrying its own served-book route. The alternative, injecting a registration of SEED.html's `/sw.js` into the reader page, was weighed and set aside: a reader-only visitor would download the editor's whole precache (the app, ten PDF fonts, axe, foliate, the extension catalog) and reinstall on every editor release.

Scope `/READ.html` and route `/READ.html/__book/`, settled 19 December 2026. The scope equals the manifest's scope and needs no `Service-Worker-Allowed` header; a `/READ` scope would also capture `/READ.webmanifest`, `/READ.sw.js` and any `/READ…` path, which is looser.

## How the two workers separate

Nested scopes are fine. When two registrations match a URL, the browser uses the one with the longest matching scope; a page's own subresource requests go to whichever worker controls that page, whatever their URL. With SEED.html's worker at `/` and the reader's at `/READ.html`, reader pages always belong to the reader's worker, in whichever order the two were registered. `clients.claim()` takes only clients whose longest match is the claiming registration, so SEED.html's claim on each deploy cannot take reader pages back (spec reading; verify in Firefox and WebKit).

What does not separate today is the book route. Section frames navigate to `/__book/…`, and a frame navigation is matched by scope, so it falls only inside `/`. The fix is to put the reader's route under the reader's own address: `/READ.html/__book/<id>/<path>`. Scope matching is a string prefix test, so that path is inside the `/READ.html` scope.

| Worker    | Script        | Scope        | Book route                   | Precache                                                                        |
| --------- | ------------- | ------------ | ---------------------------- | ------------------------------------------------------------------------------- |
| SEED.html | `/sw.js`      | `/`          | `/__book/…` (editor preview) | the editor shell, as now                                                        |
| READ.html | `/READ.sw.js` | `/READ.html` | `/READ.html/__book/…`        | `/READ.html`, `/READ.webmanifest`, `/icons/read-192.png`, `/icons/read-512.png` |

Each worker relays only to its own pages, and neither needs anything from the other.

## The SPA fallback (found in review)

Any path Cloudflare Pages cannot match is answered with the SEED.html app: `dist/` has no `404.html`, so Pages serves `index.html`. Checked 19 December 2026: `/READ.html/__book/x/y.xhtml` and `/READ.sw.js` both return 200 `text/html`, 1,365,640 bytes, the same as `/SEED.html`.

So a request under `/READ.html/` that reaches the network does not 404; it loads the whole editor. That happens to a section frame whenever the route is used without the reader's worker answering it (the switch-over below, the kill switch with a book open, a hard reload), and SEED.html's asset branch would then cache the editor under that URL. Phase 2 makes `functions/READ.html/[[path]].ts` the one Function for `/READ.html` and below: the reader at the exact path, a plain 404 for everything under it, so a miss is a miss.

A host that serves no `READ.sw.js` makes `register()` reject on MIME type (text/html) rather than on 404, and Chromium logs a console error. The rejection is swallowed, so the reader carries on; "silently" in the contract means no user-visible effect, not no console line. On readitinabook.com the file exists, so this applies only to other hosts.

## Phase 1 — read-html: the route and the registration

Scope and route, computed once at start-up. The page registers with scope equal to its own pathname and derives its route from that: `<scope>/__book/`. `bookRoutePath` takes the route base as an argument so it stays testable without `location`. A reader served at an origin root (`/`) would give `//__book/`, so the derivation handles a trailing slash: the route is the scope's pathname with any trailing `/` removed, then `/__book/`. On readitinabook.com and a dedicated origin serving `/READ.html`, the route is `/READ.html/__book/…`. The reader rewrites its address with `history.pushState(location.pathname + search)` (`App.svelte`), so the pathname is stable for the life of the page.

Registration as a published interface, alongside the manifest link (`docs/PWA_MANIFEST.md`). Over http(s) only, the reader calls `navigator.serviceWorker.register('READ.sw.js', { scope: <its own pathname> })`, relative so it resolves wherever the file is served, and swallows a rejection, so a host that provides no worker gets the reader as before. The explicit scope is essential: without it the scope defaults to the script's directory, `/`, which on readitinabook.com is SEED.html's registration, and the two would replace each other.

Book-carrying payload copies and saved copies carry the same line. From `file://` it never runs; on another host it is rejected unless that host serves a `READ.sw.js` beside the file, which is opting in. A copy's scope is its own pathname, so nothing it registers can match readitinabook.com's reader. `PAYLOAD_SLOT.md` says so.

Use the route only under the reader's own worker. `isBookServingAvailable` today asks only whether some worker controls the page. During the switch-over an existing SEED.html user's reader page is still controlled by SEED.html's root worker, which would pass `/READ.html/__book/…` frame navigations to the network and load the editor in the frame (the SPA fallback above). The check becomes: the controller's `scriptURL` resolves to the `READ.sw.js` beside this page. Under any other controller, or none, sections load as `srcdoc`, as they do today.

A consequence: a new reader page under SEED.html's worker no longer listens for `book-file` messages at all (`startBookServer` is gated on the same check), so SEED.html's relay hears neither `ok` nor `not-mine` from it. That is correct, since it holds no editor book, and it matters only to the timing point in phase 2.

Docs. `SERVED_BOOK.md`: the route is under the reader's address, the worker is the one the reader registers, and the relay asks the reader's own pages. `PWA_MANIFEST.md` holds the registration interface (settled 19 December 2026): its "future dedicated origin can add its own service worker" note becomes the contract for the registration line, beside the manifest link's. `PAYLOAD_SLOT.md`: copies carry the registration line and what it does off-host.

Tests: unit tests for the scope and route derivation (including a root-served reader) and the controller check; a build assertion that the registration line is present once in both builds, like the existing manifest-link assertion. The e2e suite runs without a worker, so the worker path is verified by the host (phase 3).

Release: a minor version bump (a new published interface), changelog line, tag; then vendor `dist-single/READ.html` into SEED.html's `public/read/READ.html` with `VENDORED.md` updated.

## Phase 2 — SEED.html: the reader's worker

`src/pwa/read-sw-template.js`, emitted to `dist/READ.sw.js` by the build alongside `sw.js`. Its version stamp is a hash of `public/read/READ.html`, the manifest, the two icons, the template and the shared relay source, not the build time, so the worker reinstalls when the reader or the worker's own code changes and reader users don't pay for editor releases.

Scope from the registration. The worker reads `new URL(self.registration.scope).pathname` and derives its navigation path and book route from it, rather than hard-coding `/READ.html`, so it matches what the page computed.

Install: precache the four files in the table with `cache: 'reload'` requests, then `skipWaiting`. `/READ.html` is the Pages Function's response, a 200 that is not a redirect (`cache-control: public, max-age=0, must-revalidate`), so `cache.addAll` accepts it. Activate: delete older `read-shell-*` caches only (never `seed-shell-*`), then `clients.claim()`, which also moves an open reader page off SEED.html's worker.

Fetch. The worker sees every request from the pages it controls, whatever their URL: `?book=` downloads, catalog fetches, the manifest and icons, and a book frame's absolute-path references. So the handler is written in that knowledge, in this order:

- The book route under the scope: the relay.
- A navigation to the scope path (any query string): network-first, refresh the cached copy on a direct 200, fall back to the cached `/READ.html` offline, so `?book=` and `?catalog=` addresses open offline and a stored book opens from the library (a `?book=` link to a stored book already opens the stored copy without downloading). The cache key is the literal path, so no `ignoreSearch` is needed.
- The precache list (manifest, icons): cache-first, so the installed app's manifest and icons load offline.
- Everything else, including cross-origin book and catalog downloads: not handled, so it goes to the network as it does today. The reader is a single file and fetches no other same-origin assets of its own (no literal `fetch(` or `import(` of a same-origin path in `dist-single/READ.html`).

The book relay. Parsing, the `MessageChannel` round trip, the not-found grace, the timeout, `Range` and the 206/416 handling are the same as in `sw.js`. Factor them into `src/pwa/book-relay.js` and have the build inline it into both workers, rather than a runtime `importScripts`, so each worker stays one self-contained file with its own version. The reader's copy asks only window clients whose URL is under its scope.

Fix the relay's shortcut while factoring it. Book frames are window clients too and never answer, so "every client said not-mine" (`sw-template.js`, `notMine === windows.length`) can never be reached while a book is open, and a file no page holds waits the full 10 s for a 504. The shared relay leaves out clients whose path is under its own book route, so it asks only pages. This is a fix to existing behaviour in SEED.html's worker as well.

The 404 Function. `functions/READ.html/[[path]].ts` serves the reader at `/READ.html` and answers every other path under it with a plain 404 (see the SPA fallback above). It replaces `functions/READ.html.ts`: tried side by side under wrangler, the optional catch-all also matched `/READ.html` itself, ahead of the sibling file, and its pass-through fell to the not-found fallback, serving the editor at `/READ.html`. One Function owning both is deterministic.

SEED.html's worker: no route change. Leave `/read/READ.html` in its precache ("package as READ" needs it), and add `/READ.html` (settled 19 December 2026), so an author who has never opened the reader online can still open it offline, from Read on the Publish surfaces or the standalone-PWA overlay. Precaching alone is not enough: the overlay and Read tabs navigate to `/READ.html?book=blob:…`, and the asset branch matches the full URL, so it would miss. SEED.html's worker gets a `/READ.html` navigation rule like its `/SEED.html` one: network-first, falling back to the cached `/READ.html`. It applies only while the reader's worker is not registered, since once it is, reader pages belong to it. A reader page loaded this way offline tries to register `READ.sw.js`, fails without the network, and registers on its next online load.

Dev server: serve `READ.sw.js` from the template the way `/sw.js` is served (`vite.config.ts`, the dev middleware with a `dev-` version), with the precache off in dev as `sw.js` does, so the route works against `npm run dev`. Dev does not match production for misses: connect's `use('/READ.html')` is a prefix match, so `/READ.html/__book/…` without a worker returns the reader itself there, not a 404. Switch-over and miss behaviour are verified under wrangler (phase 3), not in dev.

Kill switch, written down not built: if the reader's worker ever misbehaves in the field, deploy a `READ.sw.js` that unregisters itself and clears its caches. A book open at that moment loses its route; with the 404 Function the frame shows nothing rather than the editor, and the next load uses `srcdoc`.

## Phase 3 — verification

Locally under `wrangler pages dev dist --compatibility-date=2026-05-03` (the installed wrangler's runtime refuses today's date), not `vite preview`: preview runs no Pages Functions, and the `/READ.html` dev middleware is `apply: 'serve'` only, so `/READ.html` there falls to the SPA fallback. Then a preview deploy.

In Chromium, Firefox and WebKit:

- A fresh profile opening only /READ.html registers `READ.sw.js` at scope `/READ.html`.
- An offline reload works, and the manifest and icons are fetched offline.
- A `?book=` link to a stored book opens offline.
- A consented interactive book's runtime-built media plays from `/READ.html/__book/…`.
- A missing file under the route answers 404 within the grace period, not after the 10 s timeout.
- `/READ.html/anything` over the network returns the 404 Function's response, not the editor.

Coexistence:

- SEED.html first, then READ.html, and the reverse: two registrations, each page controlled by its own worker.
- SEED.html's preview still uses `/__book/`, and the editor's device preview (`read-preview.ts`) is unaffected.
- Read from Publish still opens the book (a `blob:` `?book=`), and the standalone-SEED.html overlay still renders the reader.
- Offline, in a profile that has used SEED.html but never opened the reader: Read from Publish and the overlay open the reader from SEED.html's precache.
- A SEED.html deploy, then claim, while a reader tab is open: the reader tab stays with the reader's worker.

Switch-over: a profile with today's production state (SEED.html's worker controlling a reader page) loads the new reader. The first book opens as `srcdoc` with no editor in any frame, and after claim or a reload it uses the route.

Kill switch: deploy the unregistering worker locally with a book open; frames show the 404, not the editor, and a reload reads with `srcdoc`.

On devices: iPhone and iPad home-screen READ.html opened online once, then offline. A home-screen app has storage separate from Safari's, and its first load is uncontrolled until the claim, so also test killing the app quickly after its first launch, then opening it offline. Android Chrome installed app offline.

## Phase 2 local results (Chromium, wrangler, 19 December 2026)

Routes: `/READ.html` and `/READ.html?book=…` serve the reader; `/READ.html/__book/…` and `/READ.html/` are a plain 404; `/SEED.html` unchanged; `/read/READ.html` still a 301.

Reader only, fresh profile: one registration, scope `/READ.html`, controller `READ.sw.js`, cache `read-shell-<hash>` holding exactly the page, manifest and two icons. A book opened by `?book=` loads its section from `/READ.html/__book/<id>/OEBPS/chapter1.xhtml`. An unknown book under the route answers 404 in 3 ms (all pages said not-mine, frames no longer counted); a missing file of the open book answers 404 after the 400 ms grace. Offline, a `?book=` reload opens the reader, and the manifest and icon load from cache.

Switch-over: with `READ.sw.js` withheld, a reader page under SEED.html's worker loads its chapter as `srcdoc`, never the editor. Once the reader's worker is available, a reload gives two registrations (`/` and `/READ.html`), the reader page under `READ.sw.js` and the SEED.html page under `sw.js`. A book open during that first load stays `srcdoc` until the next load.

Author offline: with only SEED.html's worker installed, `/READ.html?book=blob:…` opens offline from its precache, in a tab and in an iframe (the overlay's case).

Harness note: Playwright's `context.route` stops SEED.html's precache from filling, and `waitForFunction` with an async predicate does not wait; poll with `evaluate` instead.

Not yet: Firefox, WebKit, devices, the kill switch, a deploy-then-claim with a reader tab open.

## Phase 3 local results (Chromium and Firefox, wrangler, 19 December 2026)

Run against the build with the released reader (0.16.0; reader worker version `c9486bd6df67912d`), by a Playwright script in each engine. Both engines agree on every check.

| Check                                       | Result in both                                                                                                                         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Reader only, fresh profile                  | One registration, scope `/READ.html`, controller `READ.sw.js`; cache holds exactly the page, manifest and two icons                    |
| A book by `?book=`                          | Section loads from `/READ.html/__book/<id>/OEBPS/chapter1.xhtml`                                                                       |
| Unknown book under the route                | 404 at once (2 ms Chromium, 48 ms Firefox)                                                                                             |
| Missing file of the open book               | 404 after the grace (408 ms, 418 ms)                                                                                                   |
| Media `Range` request                       | 206, `bytes 0-99/662072`                                                                                                               |
| Offline reload of `?book=`                  | Opens; manifest and both icons 200 from cache                                                                                          |
| Switch-over (`READ.sw.js` absent)           | Reader page under `/sw.js`, chapter as `srcdoc` ("Chapter One"), never the editor                                                      |
| After the reader's worker arrives           | Two registrations (`/`, `/READ.html`); reader under `READ.sw.js` with the route; SEED.html page under `sw.js`                          |
| Author who never opened the reader, offline | Reader 0.16.0 opens from SEED.html's precache, in a tab and in an iframe                                                               |
| SEED.html redeploy with a reader tab open   | New `seed-shell-*` cache; the reader tab stays under `READ.sw.js`, its cache untouched                                                 |
| Kill switch with a book open                | Worker unregisters and clears its cache; the route then answers the Function's plain 404, not the editor; a reload reads with `srcdoc` |

In Firefox, Playwright's `context.route` does not intercept the worker script fetch, so the switch-over was rerun with `dist/READ.sw.js` hidden on the server.

Still owed: Safari (WebKit has no Playwright build for macOS 13), and the devices (iPhone and iPad home-screen app, Android installed app), which need https, so a preview deploy.

## Device round (preview deploy, 19 December 2026)

Preview at reader-worker.readitinabook.pages.dev (worker version `c9486bd6df67912d`): routes as local, a fresh Chromium profile registers `READ.sw.js` at `/READ.html` and reloads offline. On the author's devices the installed reader was "mostly good". Two READ.html problems surfaced that do not look caused by the worker, logged in process/READ_HTML_ISSUES.md: a first-open `Range.setEnd` error on an imported Gorani book, and a YouTube link leaving the iPad home-screen app on a blank page.

## Docs and records

`docs/DEPLOYMENT.md` (two workers, the 404 Function), `public/read/VENDORED.md`, a `process/DECISIONS.md` line (the reader has its own worker; scope `/READ.html`; route under the reader's address), changelog lines in both repos ("READ.html opens offline once installed").

## Open

Whether SEED.html's own in-app reader preview should eventually move to the reader's worker; not needed for this plan.
