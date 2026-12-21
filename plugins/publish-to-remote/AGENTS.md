# AGENTS.md

Best practices for agents working on this Svelte plugin project.

## Architecture

The host mounts this one build three times, naming a **surface** in the `init` message (see `process/PUBLISH_REWORK.md` and `src/lib/plugins/API.md` in the host repo):

- `send` — the "Publish to the web" band on the host's Share page: one row per destination saying what the open book's latest package is doing there, with Send, Package and send (the host packages via `package`/`packaged`, the band validates, then sends whatever the check finds) and an "In the catalog" switch. Content-height (the host measures the body).
- `published` — the host's Published page: a destination picker, the catalog's identity and state, every EPUB on the destination as a row with a switch per feed, and the books here not sent there. Getting a book is the `status` surface's (Books). Fills the frame.
- `destinations` — Settings › You › Destinations: the list with Edit / Reconnect / Remove and the add form. Content-height.
- `status` — hidden on the host's Books view: reports the destinations and the exchange record (`remote-status`), lists the destinations Books asks for (`list-shelves` → `remote-shelf`), and gets a book for Get it (`get-book` → `import-epub` → `got-book`). `src/components/StatusSurface.svelte`; the per-destination report is `src/status-report.ts` (tested).

**Separation of concerns:**
- `src/index.ts` — message handling: records the surface, the directory handle, the open book's identifier and the identifiers of every book on the device
- `src/App.svelte` — loads the destinations once, renders the surface, hosts the toast
- `src/components/{Send,Published,Destinations}Surface.svelte` — the three surfaces; `ConfigureForm.svelte` (add/edit a destination), `ValidationModal.svelte` (the epubcheck report), `CatalogIdentityForm.svelte`, `ImportDialog.svelte`, `Switch.svelte`, `DestinationBadge.svelte`, `Toast.svelte`
- `src/remotes.ts` — the destinations store (remotes.json in OPFS) synced across frames over a BroadcastChannel; `announceContentChanged` tells other frames to list a destination again
- `src/local-packages.ts` — the packages in the handed directory joined with their sidecars
- `src/remote-status.ts` — listing with reachability named (`ok` / `sign-in` / `reconnect` / `unplugged` / `error`), and the pure derivations: `sendStateFor` (the Send row) and `shelfFor` (the Published shelf); tested
- `src/catalog.ts` — list every feed on a destination (`catalogFilesOn`, the destination's own first), read them (`loadCatalog`, `loadCatalogs`), write one from a key set (`writeCatalog`, hosting the cover thumbnails), feed URL per remote type; tested
- `src/feed-cache.ts` — feed texts cached in OPFS by destination, file and listing stamp, shared by every frame; tested with a memory store
- `src/send.ts` — `sendPackage` (upload, then rewrite every feed that already lists the book, the new package replacing the old; a first send goes into the first feed) with its decision in the pure `catalogWritesForSend`, and `setInCatalog`; tested
- `src/share-links.ts` — a file's public link (`publicLinkFor`), the destination's reader link with `{url}` filled (`readerLinkFor`), and `copyShareLink` (copy and toast) behind every Copy link / Copy reader link button; tested
- `src/host-package.ts` — `requestPackage`, the `package` request to the host for Package and send; tested
- `src/host-import.ts` — `requestImport`, the `import-epub` request (Get it and Update from Books, Update on the Share band); resolves with the host's `imported` answer; tested
- `src/exchanges.ts` — the exchange record (`exchanges.json` in the plugin's OPFS): per book identifier and destination, the package last sent there or got from there, with the destination's own time for it; written by `sendPackage`, by Get it and Update on Books and by Update on the Share band, forgotten when a destination is removed; tested
- `src/oauth-channel.ts` — the sign-in popup round trip shared by Solid and remoteStorage: `callbackFrom` (App.svelte reads a code from the query or a token from the fragment), `awaitCallback` (the opener waits for it); tested
- `src/reconnect.ts` — a Solid or remoteStorage sign-in renewed; a device permission re-granted; `forgetSignIn` when the last destination using a sign-in is removed; tested
- `src/types.ts` — message shapes mirrored from the host contract; discriminated union of remote configs
- `src/remote-ops.ts` — dispatch layer for remote storage operations, including `downloadFile` for every type
- `src/opfs.ts` — remotes.json and the sidecars; `src/s3-upload.ts`, `src/webdav-upload.ts`, `src/solid-auth.ts` + `src/solid-upload.ts`, `src/remotestorage-auth.ts` (WebFinger, implicit-grant popup) + `src/remotestorage-token.ts` + `src/remotestorage-upload.ts` (`process/REMOTESTORAGE_DESTINATION.md`), `src/device-upload.ts` — one module per remote type

**Data flow:**
- Destinations live in the plugin's own OPFS (`remotes.json`), shared by every frame; the host never sees them
- "Known on this device" = the host's `knownIdentifiers` (dc:identifiers of its books); a remote EPUB's identifier comes from the local sidecar of the same filename or from the catalog entry with the same acquisition URL
- The feed on the destination is the truth for catalog membership and identity; every change regenerates the whole file. A destination can carry several feeds; each is handled on its own, and Send updates every feed that lists the book and no other; a first send goes into the destination's first feed only
- Get it / Update: the plugin downloads the bytes and posts `import-epub` to the host, which runs its normal importer (or, with `replace`, its Update)

## Key Patterns

### Svelte 5 Runes

**`$state()` vs `$derived()` — the critical distinction:**
- `$state()` — mutable variable; can be reassigned (`view = 'configure'` works)
- `$derived()` — read-only computed value; assigning to it silently fails or throws

Rule: if a variable is ever directly assigned in an event handler or async function, use `$state()`. Only use `$derived()` for values that are always computed from other state (e.g., `activeRemote` computed from `remotesStore`).

**`SvelteMap` from `svelte/reactivity`** — already deeply reactive, no `$state()` wrapper. Mutate in place:
```ts
let epubValidationStatus: Map<string, ...> = new SvelteMap();
epubValidationStatus.set(key, value);  // reactive — do this
epubValidationStatus = new SvelteMap(...);  // do NOT reassign
```

**Event syntax:** Use `onclick` not `on:click`. No modifiers — call `e.stopPropagation()` explicitly.

**One-time initialization — use `onMount`:**
```svelte
onMount(async () => {
  await doOneTimeSetup();
});
```

### File System Access

**Reading files from OPFS (shared credentials):**
```ts
const root = await navigator.storage.getDirectory();
const fileHandle = await root.getFileHandle('config.json', { create: true });
const file = await fileHandle.getFile();
const content = await file.text();
```

**Enumerating project files (via dirHandle from parent):**
```ts
for await (const entry of dirHandle.values()) {
  if (entry.kind === 'file' && entry.name.endsWith('.epub')) {
    const file = await entry.getFile();
  }
}
```
See [MDN: File System API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API).

### Error Handling

**Remote operations return `{ success, error?, ... }` — check the error field:**
```ts
const result = await listFiles(remote);
if (result.error === SOLID_AUTH_REQUIRED) {
  // Specific error: the sign-in lapsed, offer Reconnect
} else if (result.error) {
  // General error: display message
}
```

All remote-ops functions return result objects with optional `error` field, never throw. This allows UI to handle errors gracefully without try-catch blocks.

## Linting

Run `npm run lint` to check for errors. Run `npm run lint:fix` to auto-fix. Config is in `eslint.config.js` (ESLint 9 flat config format). Rules:
- `@typescript-eslint/no-explicit-any`: off (too noisy for this project)
- `@typescript-eslint/no-unused-vars`: error, with `argsIgnorePattern: '^_'` (prefix unused args with `_`)
- Svelte a11y rules from `eslint-plugin-svelte` flat/recommended config

## Testing

**Manual testing workflow** (in the host app, served over http, with the plugin built):
1. Open Settings › Destinations; add a destination
2. Select remote type (S3-compatible, WebDAV, Solid pod or USB e-reader)
3. **For S3:**
   - Enter Access Key ID and Secret Access Key
   - Select endpoint (Cloudflare R2, Backblaze B2, AWS S3, or custom)
   - Bucket name and region
4. Verify:
   - The Share page's band lists the destination and says "Not sent"
   - Send uploads the latest package; the row reads "Sent just now"; the switch is on
   - Published shows the book on the destination; Copy feed link gives the catalog URL; Remove deletes the file and updates the feed
5. Reload page — remote config and credentials should persist

**Debugging in browser console:**
- Network tab: check API calls for correct headers, request/response formats
- S3: verify aws4fetch signature and endpoint URL construction
- All remotes: check localStorage for persisted config


## Known Issues & Future Work

**Current status:** S3/R2, WebDAV, Solid and USB e-readers confirmed working end-to-end.

**Current limitations:**
- No batch upload UI (files uploaded one at a time)
**Nice-to-haves for future sessions:**
- Add file preview/metadata display in file list
- Add upload progress bar (currently just success/failure)
- Support OPDS catalog generation from uploaded files
- Export/import remote config as JSON for easy sharing
- Add retry logic for failed uploads
- Support multiple remotes of same type with different credentials

## Recent Changes

**ESLint setup:** Added `eslint.config.js` (ESLint 9 flat config) with TypeScript and Svelte support. Run `npm run lint`.

**Svelte 5 migration fixes:** Corrected `$derived()` → `$state()` for all mutable state variables. Fixed `SvelteMap` to mutate in place rather than reassign. Fixed event syntax (`onclick` not `on:click`).

**EPUB validation:** Validation report modal fixed (duplicate key crash on repeated messages). Validation status tracked per-file in `SvelteMap`.
