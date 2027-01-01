# Plugin Architecture Specification

## Governing Principle

The core app is a self-contained, embeddable `.html` file. It is designed to be bundled inside any epub it creates, ensuring future readers can open and edit the epub with no external dependencies. This constraint is non-negotiable.

The plugin layer exists to provide a richer feature set that is only relevant when the app is served over HTTP — either from the author's own hosting or a local `python -m http.server`. Plugins are never loaded from a `file:` URL. They carry heavy dependencies, external service integrations, or workflow automation that would be inappropriate to bundle into the core app.

**Decision rule:** if a feature requires a heavy dependency, an external service, or is irrelevant to a reader making modest text corrections, it belongs in the plugin layer, not the core.

**Plugin build expectations:** Each plugin is a self-contained build artifact with its dependencies bundled into the single `.html` entry point. Plugins must not rely on CDN imports at runtime. This preserves offline capability for the HTTP-served use case — a user running `python -m http.server` locally should be able to use all plugins without internet access. The only plugins exempt from this are those whose entire purpose is network access (remote publish), and even those should fail gracefully with a clear message rather than silently breaking.

**Design principle for this spec:** keep the contract as small as the real plugins actually demand. Message types, presentation modes, and conventions are added only when a concrete plugin needs them — not speculatively.

---

## Architecture Overview

```
core app (self-contained .html)
│
├── loads plugins/manifest.json (HTTP only)
├── checks each plugin is supported by this browser
└── for each surface:
    │
    ├── panel  → mounts plugin iframe above the editor textarea
    └── view   → if plugin available: mounts plugin iframe full-frame
                 else: renders the core's own full-frame feature
        │
        ├── postMessage API (minimal: init ↓, insert ↑)
        └── OPFS: core hands the plugin a directory handle in `init`;
                  plugins manage their own private storage independently
```

The core never brokers OPFS access through postMessage. It hands over a single `FileSystemDirectoryHandle` at launch; from there the plugin reads/writes directly.

---

## Plugin Discovery

Plugins are discovered via a build-generated manifest file at `plugins/manifest.json`, relative to the main app URL. The manifest is produced automatically at build time by scanning `plugins/*.html`. Adding a new plugin requires dropping an `.html` file into the plugins folder and running the build — no manual manifest editing.

The main app fetches the manifest on load when running over HTTP. If the fetch fails or the app is running from a `file:` URL, no plugins are loaded (the core features stand on their own).

A plugin is used when it is **available** (listed in `plugins/manifest.json`, its file present and served over HTTP) and **supported** by this browser (`pluginSupported` in `plugin-registry.ts`, e.g. Web MIDI for MIDI Note Entry); otherwise the relevant core feature is shown. There is no per-user switch: the served app's manifest decides which plugins exist (see [No enablement](#no-enablement)).

### Manifest Schema

```json
[
  {
    "id": "audio-clip-editor",
    "name": "Audio Clip Editor",
    "entry": "audio-clip-editor/plugin.html",
    "presentation": "panel"
  },
  {
    "id": "publish-to-remote",
    "name": "Publish to Remote",
    "entry": "publish-to-remote/plugin.html",
    "presentation": "view"
  }
]
```

**Fields:**

| Field          | Type   | Description                               |
| -------------- | ------ | ----------------------------------------- |
| `id`           | string | Unique identifier                         |
| `name`         | string | Display name for the settings list        |
| `entry`        | string | Filename of the plugin's HTML entry point |
| `presentation` | enum   | `panel` or `view` — see below             |

The core currently has hardcoded knowledge of which surface each known plugin id binds to (`publish-to-remote` → the Publish view, `audio-clip-editor` → the editor panel). A generalized extension-point registry is deferred until more than one `view` plugin exists.

---

## Presentation Modes

Two modes only: `panel` and `view`.

### `panel`

A content-sized region above the editor textarea, toggled by a button in the editor toolbar. Suited to plugins that augment content editing in context. The host tracks the plugin document's intrinsic height (same-origin ResizeObserver — no resize message), capped at half the viewport; the plugin's body must therefore be auto-height, not `height: 100%`.

**Example:** Audio Clip Editor — sits alongside the active textarea and inserts a formatted clip reference at the cursor position via the `insert` message.

### `view`

A dedicated sidebar surface (alongside the existing sidebar sections). Its content area is filled **entirely by the plugin iframe**, which draws its own internal layout.

Crucially, a `view` surface is backed by a **complete full-frame core feature** that runs when the plugin is unavailable. This is not a placeholder or an upsell — it is a working feature in its own right. The plugin is purely additive: when present it takes over the whole frame and layers richer capability on top.

**Example:** the **Publish** view. The core feature is a full-frame local-epub manager (an elaborated "package-then-download"). The publish plugin replaces the whole frame with a richer UI that adds remote storage (see [The Publish View](#the-publish-view)).

---

## postMessage API

The API is intentionally minimal — only the two messages the current plugins actually use.

### Main → Plugin (on launch)

```json
{
  "type": "init",
  "projectId": "publish",
  "opfsDirHandle": "FileSystemDirectoryHandle",
  "opfsDirPath": ["workspaces", "publish"],
  "surface": "send"
}
```

Sent once the plugin has posted `plugin-ready`. Provides:

- `opfsDirHandle` — a live handle to the shared output directory (the packaged-epub area). The plugin operates within this handle; it does not navigate the core's OPFS layout by path. WebKit cannot clone handles into iframes, so `opfsDirPath` names the same directory for the plugin to resolve itself.
- `surface` — for a plugin with several surfaces, which one this frame is (see below). Absent for single-surface plugins.

`FileSystemDirectoryHandle` is structured-cloneable across same-origin postMessage, so the handle is transferred directly.

### Plugin → Main (content insertion)

```json
{
  "type": "insert",
  "content": "string"
}
```

Inserts a string at the cursor position in the currently active textarea. The content is always a plain string — HTML, markdown, or plain text — assembled by the plugin. The main app performs the insertion without interpreting the format. Used by `panel` plugins. The insertion goes through the browser's own editing (`insertIntoTextarea`, `src/lib/editor/insert-text.ts`), so the author can undo it, and the edits before it, with Cmd-Z.

### Plugin → Main → Plugin (describing the book for a PDF)

```json
{ "type": "describe-book", "requestId": "string" }
```

The accessible-pdf plugin asks for the open book laid out and measured. The host builds the same paginated document as Save as PDF, lays it out with Paged.js in a frame off screen, measures it into a page description (`src/lib/pdf/page-description.ts`, loaded from `pdf/measure.js` beside the app) and gathers the book's font files from its `@font-face` rules and its image files, JPEG and PNG as they are and other formats as PNG (`src/lib/pdf/accessible-pdf.ts`). It answers with `{ "type": "book-described", "requestId", "description", "fonts": [ArrayBuffer], "images": [ArrayBuffer], "author", "missingFonts": [string], "skippedChapterIds": [string] }`, or `{ "type": "book-described", "requestId", "error" }`. The plugin writes the PDF itself; the host never sees it.

### Main → Plugin → Main (validating the latest package)

```json
{ "type": "validate", "requestId": "string" }
```

The host asks the publish plugin's Send surface to run epubcheck on the open book's latest package, exactly as its Validate button does: the report is saved and published to the host the same way, and the report dialog opens when there are findings. Sent for the agent bridge's `seed_validate` (process/BRIDGE_HANDOVER_TOOLS.md); the host switches to the Share view first so the surface is mounted, and `PluginFrame` registers the request with `src/lib/plugins/package-validator.ts` while the plugin is alive. The plugin answers `{ "type": "validated", "requestId", "report" }` (the `ValidationReport` shape `validation-report.ts` reads), or `{ "type": "validated", "requestId", "error" }` when there is no package yet or epubcheck failed.

### Plugin → Main → Plugin (packaging the open book)

```json
{ "type": "package", "requestId": "string" }
```

The publish plugin's Send surface asks the host to package the open book, exactly as the Share page's Package EPUB does (with the page's "render every chapter first" choice, which unticks after use), for a destination row's "Package and send". The host's packaging progress shows on the Share page as usual, and `epub-packaged` re-sends `init` as after any package. The host answers `{ "type": "packaged", "requestId", "filename" }`, the new file in the shared output directory, or `{ "type": "packaged", "requestId", "error" }` (read-only book, packaging already running, packaging failed). The plugin then validates that file itself and sends it; the check advises (the band's summary shows its counts) and never stops the send.

### Plugin → Main → Plugin (adding a media file)

```json
{ "type": "add-media", "requestId": "string", "filename": "string", "mediaType": "audio/mpeg", "bytes": "ArrayBuffer" }
```

Adds a file the plugin made to the open book's manifest, through the same import path as a file dropped on the editor (EPUB-safe path, unique href, rollback on a failed write). Only the host writes the OPF, which is why this is a request. The host answers with `{ "type": "media-added", "requestId", "href" }`, or `{ "type": "media-added", "requestId", "error" }`. Audio types only for now; the panel host answers only where the editor gives it a handler (the audio panel). Used by the Audio Clip Editor's recorder.

---

## OPFS Conventions

OPFS is the storage substrate, but the core does **not** impose a path layout on plugins. Instead:

### Handed-over handle (the contract)

The core passes a `FileSystemDirectoryHandle` in the `init` message. This handle _is_ the access contract: plugins operate within it rather than resolving core paths like `/workspaces/{id}/` themselves, so the core can reorganise its storage without breaking plugins. **What the handle points at depends on the surface:**

- **`view` (publish)** — the shared output directory holding the packaged epub files the main app produces. The publish plugin lists and uploads these; the core's own Publish feature lists and downloads them.
- **`panel` (audio clip editor)** — the **active project's workspace root**. A plugin is a trusted extension of the core app, not a security boundary: the panel plugin navigates the EPUB-standard container structure itself (`META-INF/container.xml` → OPF → manifest) to find the files it works on, and keeps its project-resident data under `SOURCE/plugins/{id}/` inside that workspace (see process/AUDIO_CLIP_PLUGIN_DESIGN.md). Within the workspace it follows EPUB structure, not core-internal conventions.

### Plugin-private storage

Anything private to a plugin — for example the publish plugin's remote credentials (R2 keys, Solid sign-ins, remoteStorage tokens) — is stored in the plugin's **own** OPFS area, which the plugin obtains itself via `navigator.storage.getDirectory()` (it is same-origin with the core). The core neither knows about nor brokers this storage. There is no `/plugins/{id}/` convention.

Credentials stored in OPFS are volatile: not backed up, not synced, and lost if the user clears OPFS storage. Plugins are responsible for communicating this to the user.

---

## Plugin Lifecycle

### `panel` plugins

1. User toggles the panel from the editor toolbar.
2. Main app mounts the iframe with the plugin entry point (host component: `src/lib/components/plugins/PluginPanel.svelte`).
3. Plugin posts `plugin-ready`; main app answers with `init` (workspace-root handle) and `context`. If the handshake never completes (offline, 404, crash) — or there is no OPFS backend to hand over — the panel falls back to the built-in core feature with a retry affordance.
4. Plugin renders its UI, reading the workspace through the handed handle.
5. Plugin sends `insert` to place content at the cursor.
6. User toggles the panel closed (main app unmounts the iframe).

### `view` plugins

1. User opens the view's sidebar action.
2. Main app checks the surface's plugin: if **available and supported**, it mounts the plugin iframe full-frame and sends `init` (with the output-dir handle); the plugin draws its own layout.
3. Otherwise the main app renders the **core full-frame feature** for that surface.
4. The plugin accesses the handed-over output dir and its own private OPFS storage directly. There is no further message traffic in the current design.

---

## The Publish plugin's three surfaces

The publish plugin is the sole `view` plugin, and it is mounted in three places rather than one. The host names the surface in the `init` message (`surface`), and the plugin renders only that surface (process/PUBLISH_REWORK.md). Each mount is a `src/lib/components/plugins/PluginFrame.svelte`, which owns the handshake, the failure fallback and the message routing.

- **`send`** — the "Publish to the web" band on the Share page. The plugin lists the user's destinations, says what the open book's latest package is doing on each (matched by the `activeIdentifier` from `context`), and offers Send, Package and send (packaged through the `package` message, checked with epubcheck, and sent whatever the check finds) and an "In the catalog" switch. The head of the band validates the latest package (epubcheck) and shows the report. The frame is content-height: the host watches the plugin document's height (same-origin ResizeObserver) like a `panel`.
- **`published`** — the Published page beside Books, the place for catalogs. A destination picker, the catalog's identity, and every EPUB on the destination as a row with a switch per feed, Copy link, and Remove; the books here not sent there, with Send. Getting a book is on Books (the `status` surface). The frame fills the page.
- **`destinations`** — the Destinations section of Settings › You. The list of destinations with Edit / Reconnect / Remove, and the add form. Content-height.
- **`status`** — mounted hidden on Books (`hidden` on PluginFrame; it shows nothing when it fails). It reports, and the core caches what it says in localStorage (`src/lib/plugins/remote-shelf.svelte.ts`) so Books shows the last known shelves at once. Its messages are below.

The three frames may be alive at once (the Settings sheet opens over Share). The plugin keeps its destinations in its own OPFS file and tells its other frames about changes over a `BroadcastChannel`, so a destination added in Settings appears in the band without a reload.

**Validation** (epubcheck-ts) stays in this plugin, on the `send` surface. There is no standalone validator plugin and no background auto-run; the report is mirrored into localStorage for the editor's checks panel (`src/lib/plugins/validation-report.ts`).

**Core fallback feature** (plugin unavailable or disabled): the Share page's own cards and packaged-files table. The band, the Published page and the Destinations section are simply absent. When the user clicks **Package EPUB** an epub file is generated, stored in `/publish` and the Share tab is selected.

### Messages the publish surfaces add

- `context.knownIdentifiers` (main → plugin): the dc:identifiers of every book on this device, so the shelf can tell "known here" from "importable".
- `navigate` (plugin → main): open the chapter for a content-document path flagged by epubcheck.
- `read-epub` (plugin → main): open a packaged or remote EPUB in the reader tab.
- `remote-status` (plugin → main, `status` surface): `{ destinations: [{ id, name }], exchanges }` — the destinations by name and the whole exchange record, keyed by dc:identifier then destination id. Sent by the `status` surface when it starts and after a get, and by the Send band and Published whenever they change the record; PluginFrame caches it whichever surface sends it (it drives the Share dot). Books answers with `list-shelves` for the destinations it lists (the only one, or the author's choice of several).
- `list-shelves` (main → plugin): `{ remoteIds }` — the plugin lists each and answers `remote-shelf`: `{ remoteId, reach, books: [{ key, identifier?, title, sentAt, coverUrl?, link?, readerLink? }] }`, the newest file of each book (and every file without an identifier). `sentAt` is the destination's own time; a book here is newer there when it is later than the exchange record's `remoteModified` (`src/lib/plugins/remote-books.ts`). An unreachable destination keeps its cached books.
- `get-book` (main → plugin): `{ requestId, remoteId, key, replace? }` — Get it on Books, or with `replace` (the identifier of the book here) Update from a card's newer copy. The plugin downloads the file, hands it over with `import-epub`, records a `got` when it was imported, and answers `got-book`: `{ requestId, outcome, error? }`. The host goes to the new book only after that answer: leaving Books removes the frame, and a `got` not yet recorded would be lost.
- `import-epub` (plugin → main): `{ requestId, filename, bytes: ArrayBuffer, replace?, source? }` — the host imports the bytes as a new book through its normal import path (its "already a project here" prompt included), and answers `imported` (main → plugin): `{ requestId, outcome: 'imported' | 'opened' | 'updated' | 'cancelled' | 'failed', identifier? }`. `opened` means the author chose to open the copy already here; `identifier` is the EPUB's dc:identifier. With `replace` (the identifier of a book here) and `source` (the destination's name) the request is Update, sent from the Share band for the open book or from a Books card: the host finds the project (the open one first), checks the bytes carry that identifier, always asks the author, and replaces that project's contents in place (`src/lib/import/replace-workspace.ts`; `.workspace-metadata.json` stays), answering `updated` or `cancelled`. The plugin writes a `got` exchange only for `imported` and `updated`.
- `open` (plugin → main): `{ target: 'published' | 'destinations' }` — the host shows that screen.

---

## No enablement

Plugins have no on/off switch (removed 2026-12-20, `process/PAVED_REMOTE_WORKFLOW.md`). Every plugin in the manifest is active wherever the browser supports it; the single-file build has none.

A `panel` plugin that takes the place of a built-in panel offers a **Basic** switch beside the panel's close button, which shows the built-in instead. Today that is the Audio Clip Editor. The `view` plugins keep their core features beside them: Save as PDF beside the accessible PDF, the Share page's own packaging and download beside the publish band.

---

## Plugin Roster

| Plugin            | Presentation | Key Dependency              | Direction     |
| ----------------- | ------------ | --------------------------- | ------------- |
| Audio Clip Editor | panel        | wavesurfer.js, LAME (WASM)  | insert, add-media → main |
| Publish           | view         | epubcheck-ts, aws4fetch, N3 | OPFS / handle, validate ← main, package → main |
| Accessible PDF    | view         | PDFKit, fontkit             | describe-book → main |

The Publish plugin combines remote publishing (S3-compatible, WebDAV, Solid pods, remoteStorage, USB e-readers), OPDS catalog generation and EPUB validation in one artifact, rendered as three surfaces.

### Possible future plugins

Not committed — recorded only as candidates should the need arise: OPDS Import, Version Control. Each would be scoped (presentation mode, dependencies, storage) at the time it is actually built.

---

## Deferred Decisions

These do not need to be resolved before implementation begins.

- **Shared output directory name/path** — referred to here as the "output dir"; exact name (e.g. `/publish`) to be fixed during implementation.
- **Generalized `view` extension points** — the publish plugin's three surfaces and the accessible-pdf plugin's one (`pdf`, in the Make a PDF card's place on Share, with Save as PDF as its fallback) are hardcoded; a registry is still deferred.

## Proposed plugin.d.ts

```typescript
type InitMessage = {
  type: 'init';
  opfsDirHandle: FileSystemDirectoryHandle;
};

type InsertMessage = {
  type: 'insert';
  content: string;
};

type MainToPlugin = InitMessage;
type PluginToMain = InsertMessage;
```
