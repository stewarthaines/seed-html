# remoteStorage destination

Status: 2026-12-21. Spike run against 5apps, plan reviewed (Fable) and revised, steps 1–5 built on branch `remotestorage-destination` the same day; the author confirmed the happy path against 5apps from the dev server. Step 6, the same day: Firefox and Safari confirmed, a file name with a space is sent and linked URL-encoded, Solid sign-in still works after the shared popup code. Open: a second, self-hosted server (listings without `Last-Modified`), not available to test yet; and checking from the deployed origin.

## Why

The paved remote workflow (`process/PAVED_REMOTE_WORKFLOW.md`) makes a destination the author controls the home of a book's definitive copy. Today that means an S3 bucket, a WebDAV folder, a Solid pod or a device. S3 and WebDAV ask for keys, bucket names, CORS rules and public-read settings; Solid asks for a pod and an understanding of access rules. Each is a real barrier for an author who is not technical.

remoteStorage (an open protocol, `draft-dejong-remotestorage`) sits between them. The author signs in with an address like `name@5apps.com`; the app finds the storage server from the address, asks for access to one folder, and gets plain HTTP storage with CORS required by the spec. The address belongs to the author rather than to any one app: they can move to another provider, or run their own server (armadietto, php-remote-storage), and SEED.html works the same way.

That is the data-sovereignty case in its simplest form: no keys to paste, no vendor lock-in, and files the author can reach with any other remoteStorage app.

## What the spike showed

A throwaway page (scratchpad, not committed) ran the whole round trip against 5apps from a browser on `http://127.0.0.1`:

- WebFinger discovery from `stewarthaines@5apps.com` returned the storage root `https://storage.5apps.com/stewarthaines` and an OAuth authorization URL.
- OAuth implicit grant with `client_id` set to the page's origin, `scope` set to `seedspike:rw` and `redirect_uri` set to the page itself returned a bearer token in the URL fragment.
- PUT of a 0.5 MB EPUB to `/seedspike/spike/test.epub` and `/public/seedspike/spike/test.epub`: 201 for both. A preflighted PUT with `If-Match` worked cross-origin.
- GET of the public copy with no credentials: 200, served as `application/epub+zip` with `Content-Length`, `ETag`, `Last-Modified` and `Cache-Control: no-cache`, readable cross-origin. A reader link works.
- Range GET (`bytes=0-99`): 206 with `Content-Range`.
- Folder listing with the token: `application/ld+json`, each item with `Content-Type`, `ETag`, `Content-Length` and `Last-Modified`. Listing `/public/…/` without a token: 401, as the spec says.
- Conditional writes: a stale `If-Match` gave 412; `If-None-Match: *` on an existing file gave 412; `If-Match` with the current ETag gave 200.
- ETags are content hashes: the private and public copies had the same ETag, and re-sending the same bytes kept it.
- Size: 25 MB and 100 MB uploads were accepted (100 MB took 70 s on the author's connection). No limit was hit.

Not measured: how long a 5apps token lasts, the account's quota, whether 5apps accepts a `redirect_uri` on a path below the origin (the spike's was the origin's root page), and whether re-sending identical bytes moves `Last-Modified`.

## Shape

A fifth destination type, `remotestorage`, beside `s3-compatible`, `webdav`, `solid` and `device`. It goes through the same per-type switches as the others, so Send, Published, Books, catalogs, share links and the exchange record need no new logic. Those switches are more than `remote-ops.ts`; the full list is under step 3.

### Config

```ts
interface RemoteStorageRemoteConfig {
  id: string;
  name: string;
  type: 'remotestorage';
  /** The user address signed in with, e.g. name@5apps.com. */
  address: string;
  /** Storage root from WebFinger, no trailing slash. */
  storageRoot: string;
  /** OAuth authorization URL from WebFinger. */
  authUrl: string;
  /** The category the grant covers; files go under /public/<category>/. */
  category: string;
  catalogFilename?: string;
  readerLink?: string;
}
```

The bearer token is kept the way Solid keeps its sign-in: in the plugin's IndexedDB, keyed by address and category, not in `remotes.json`. That keeps a secret out of the file the Destinations list round-trips, lets a reconnect replace it without rewriting the config, and means a later change of category cannot reuse a token granted for another scope.

### Where files go

Everything is written under `/public/<category>/`: books, thumbnails and catalogs. Sidecars stay local, as on every destination (`catalog.ts`, `isCatalogKey`: a remote `.json` is a feed). Send is publish, so a book on a destination is a book with an address; anyone with a book's link can read it, and the folder cannot be listed without the token, the same as an S3 bucket with public read and no listing. The docs say both. A private-only variant (writing to `/<category>/` and offering no links) is not in the first version.

Listing uses `GET /public/<category>/` with the token, mapped to `S3Object`. The plugin's layout is flat (`<base>.epub`, `<base>.thumb.png`, catalog files), so one folder listing is the whole destination. The parser:

- skips subfolder items (names ending in `/`, which carry only an ETag);
- treats a 404 on the folder (nothing written yet) as empty, as Solid does;
- converts `Last-Modified` from an HTTP date to ISO, as the other backends report it;
- takes item names as stored (not percent-decoded) and encodes keys in URLs, tested with a file name containing spaces; step 6 confirms against 5apps with a real name containing a space;
- carries the item's `ETag` as a new optional `etag` field on `S3Object`, unused in the first version, so the `If-Match` step needs no new parsing.

The public URL is `<storageRoot>/public/<category>/<key>`, with no `publicUrlBase` setting.

One catalog per destination or several: the default in `allowsSeveralCatalogs` is several (only Solid is limited to one). Several is right here: the folder does not set access, so nothing ties it to one audience.

### Category

The OAuth scope names one top-level folder. The first version uses a fixed category, `seedhtml`, so SEED.html's feeds and thumbnails never sit among another app's data and the consent screen says plainly what is being granted. A shared `books` category was considered and declined for that reason.

### Discovery

WebFinger on `acct:<address>`. The link relation is `http://tools.ietf.org/id/draft-dejong-remotestorage`, or the older `remotestorage`. The authorization URL is the link's `http://tools.ietf.org/html/rfc6749#section-4.2` property, or the older `auth-endpoint`; `http://remotestorage.io/spec/version` is a property giving the protocol version, not a relation.

### Sign-in

The flow is shaped like Solid's, a popup opened straight from the click that returns to the plugin page, but needs its own code rather than reuse:

- The implicit grant returns its result in the fragment (`#access_token=…&state=…`, or `#error=access_denied&state=…`), and `App.svelte`'s callback branch reads only the query. It learns to read the fragment as well, and clears it with `history.replaceState` before the popup closes.
- Solid's `waitForCode` is private and resolves only a code. remoteStorage gets its own wait for a token, sharing `OAUTH_CHANNEL`.
- A `state` value is generated and checked.
- Unlike Solid's code, which is useless without the PKCE verifier, the token itself crosses `postMessage` and the BroadcastChannel. Both are same-origin, and the opener message is checked against `window.location.origin`; that is the accepted trade-off of the implicit grant, which is what the protocol offers.

There is no refresh token. A 401 or 403 makes the ops return a `REMOTESTORAGE_AUTH_REQUIRED` sentinel (403 means the grant's scope is wrong, which a new grant fixes, unlike Solid where 403 means no access), `listRemote` maps it to `reach: 'sign-in'`, and Reconnect runs the popup again.

Sign-out only forgets the token here: the protocol has no revocation endpoint, so the docs point to the provider's connected-apps page. Removing the destination deletes its token; today nothing deletes Solid's sign-in on removal either (`signOutOfSolid` has no caller), and the same cleanup should cover both.

Tokens belong to an origin, so dev, preview and the deployed app each need their own grant. That is expected, not a bug.

### Adding a destination

The form follows Solid's pattern: the author enters the address and presses a Sign in button, which opens the popup first (blank, from the click), runs WebFinger, then navigates the popup to the authorization URL. Once signed in, Add saves the config through the existing synchronous `buildRemote()`. A WebFinger failure says the address could not be found; a refused grant says so. There is no category field.

### Errors and uploads

Uploads use XHR, like the other backends, so Send shows progress; a 100 MB book takes over a minute. PUT always sends `Content-Type`, because the server stores it and serves it back. 507 (over quota) and 413 (too large) get plain messages.

### Newer there, and conditional writes

The first version keeps the existing check: relist before Send, compare the item's `Last-Modified` with the exchange's `remoteModified`, and show the overwrite warning.

That depends on listings carrying `Last-Modified`, which the draft added late and does not guarantee. 5apps sends it. On a server that does not, `lastModified` would be empty, `newerThere` would never fire and the Send state would always read as newer here. Step 6 checks a second server (armadietto) before the docs claim that any provider works the same.

A later step can do better with ETags, which the protocol does guarantee: record the ETag in the exchange record at send time and PUT with `If-Match`, so a book changed by another browser between the check and the upload gets 412 instead of being overwritten unseen. That changes `uploadFile`'s signature and `ExchangeRecord`, so it is a step of its own, worth doing for every destination type that supports `If-Match` (AWS S3 does since 2024; other S3-compatible services and WebDAV servers vary), not just this one.

## Steps

1. **Ops module.** `remotestorage-upload.ts`: XHR upload with progress, list (the parser above), delete, public URL, text and blob; the auth sentinel; error messages for 507 and 413. The config interface is declared here but does not yet join the `RemoteConfig` union, because joining it breaks the exhaustive switches until step 3. Unit tests with a stubbed `fetch` and XHR, using the spike's real responses as fixtures.
2. **Discovery and sign-in.** Both pre-checks are done (see Open questions). `remotestorage-auth.ts`: WebFinger (relations and properties as above), the popup flow with `state` and its own token wait, token storage in IndexedDB keyed by address and category, forgetting the token. `App.svelte` reads a fragment callback and clears it. Tests for the WebFinger parser and the callback.
3. **Wiring.** Join the union, then every per-type switch:
   - `remote-ops.ts`: upload, list, delete, public URL, text in and out, blob;
   - `opds.ts` `acquisitionUrl`, which otherwise writes feeds with empty hrefs and silently breaks matching catalog entries to books;
   - `catalog.ts`: `hasCatalog` and `CatalogRemoteConfig`;
   - `remote-status.ts`: `listRemote` (sentinel to `sign-in`) and `typeLabel` ("remoteStorage");
   - `share-links.ts` `canShareLinks`;
   - `reconnect.ts` `reconnectRemoteStorage`, and the reconnect branches in `PublishedSurface.svelte`, `SendSurface.svelte` and `DestinationsSurface.svelte`;
   - `DestinationsSurface.svelte`: `placeOf` and the kinds list, and deleting the token when the destination is removed (with Solid's sign-in alongside).
4. **Form.** `ConfigureForm.svelte`: the address field and Sign in button, the type's branches in the form's per-type sections, and edit showing the address read-only with Reconnect. Strings through the shared catalog; `npm run i18n:extract`.
5. **Docs.** A remoteStorage section in `set-up-a-destination.dj`, describing remoteStorage generally, with 5apps as the worked example and a line that self-hosting is possible; it says that anyone with a link can read a book and that the folder cannot be listed. A CHANGELOG line; the plugin's AGENTS.md and API notes; remoteStorage added to the destinations in the 2026-12-20 DECISIONS entry.
6. **Device check.** Send, Published, Books, Get it, Update and a reader link against 5apps in Firefox, Safari and Chrome, from the deployed origin. A second provider (armadietto run locally) for listings without `Last-Modified` and for URL encoding.

Each step merges when `npm run validate` and the plugin's tests pass.

## Open questions

- Does 5apps accept the plugin page's path as `redirect_uri`? Answered 2026-12-21: yes. A sign-in from `http://127.0.0.1:8791/plugins/publish-to-remote/index.html` returned to that page with a token.
- Token lifetime on 5apps: answered 2026-12-21. The consent screen lets the author choose when access expires (never, the default; 1 month; 1 day), so the code assumes nothing and relies on Reconnect. The screen reads "The app 127.0.0.1:8791 is asking for access to these folders:" and lists the category, so the deployed app will show as its host name and the category name is what the author sees; `seedhtml` reads acceptably there.
- If a provider's listings lack `Last-Modified`, should the newer-there check use ETags straight away for that destination, rather than waiting for the cross-type `If-Match` step?

## Not in scope

- The remotestorage.js library. It is built around local caching and background sync, which is the opposite of "books move by EPUB" and Send-overwrites; the few HTTP calls needed are smaller than the library.
- Writing outside `/public/<category>/`, or a private-only mode.
- History on the destination (decided 2026-12-21: sending overwrites).
