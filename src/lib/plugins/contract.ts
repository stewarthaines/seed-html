/**
 * Shared host ↔ plugin contract.
 *
 * The core app loads plugins as self-contained .html files inside an iframe and
 * talks to them through a deliberately tiny postMessage protocol (see
 * ./API.md). This module is the single source of truth for that
 * protocol: the message shapes plus runtime guards used by the host and the
 * contract tests. Plugin packages mirror these types in their own source.
 *
 * Messages, kept to what the concrete plugins actually use:
 *   - plugin-ready (plugin → main): handshake; the plugin has mounted and is
 *     listening, so the host may now send `init`.
 *   - init   (main → plugin): hands over a working-directory OPFS handle (the
 *     shared output dir) plus a projectId the plugin echoes/validates.
 *   - context (main → plugin): ambient host environment the plugin inherits and
 *     applies to its own document (theme, locale, text direction). Sent on
 *     handshake and re-sent whenever any field changes, so the iframe tracks the
 *     app live without reloading. Deliberately extensible: plugins ignore unknown
 *     fields, so new keys can be added without breaking older plugins.
 *   - insert (plugin → main): inserts a string at the editor cursor (panel
 *     plugins only; the publish `view` plugin does not use it).
 *   - navigate / read-epub (plugin → main): open a chapter, or an EPUB in the
 *     reader tab.
 *   - import-epub (plugin → main) / imported (main → plugin): import a fetched
 *     EPUB as a new book; the host replies with what happened (imported,
 *     opened the copy already here, or failed) and the book's identifier.
 *   - open (plugin → main): show the Published page or the Destinations
 *     settings.
 *   - add-media (plugin → main) / media-added (main → plugin): add a media file
 *     the plugin made (a recording) to the open book's manifest; the host
 *     replies with where it landed.
 *   - describe-book (plugin → main) / book-described (main → plugin): the
 *     accessible-pdf plugin asks for the open book laid out and measured; the
 *     host replies with the page description and the book's font files.
 *   - validate (main → plugin) / validated (plugin → main): the host asks the
 *     publish plugin's Send surface to run epubcheck on the latest package,
 *     for the agent bridge; the plugin replies with the report.
 *
 * This mirrors the wire shapes implemented by plugins/publish-to-remote/src
 * (its src/types.ts + src/index.ts). The ./API.md spec predates the
 * plugin and omits `plugin-ready`/`projectId`; this module is the source of truth.
 */

import type { ValidationReport } from './validation-report.js';

/** Presentation surface a plugin binds to. */
export type PluginPresentation = 'panel' | 'view';

/**
 * Which of its surfaces a multi-surface plugin should render. The publish
 * plugin has three: the Send band on Share, the Published page, and the
 * Destinations section of Settings (process/PUBLISH_REWORK.md). Absent →
 * the plugin's default surface (`send`). The accessible-pdf plugin has one,
 * `pdf`, in place of the Share page's Make a PDF card.
 */
export type PluginSurface = 'send' | 'published' | 'destinations' | 'pdf' | 'status';

/**
 * One entry in the build-generated `plugins/manifest.json`. Mirrors the schema
 * documented in ./API.md.
 */
export interface PluginManifestEntry {
  /** Unique identifier (e.g. 'publish'). */
  id: string;
  /** Display name shown in the Settings enablement list. */
  name: string;
  /** Filename of the plugin's built HTML entry point, relative to `plugins/`. */
  entry: string;
  /** Which surface the plugin binds to. */
  presentation: PluginPresentation;
}

/** plugin → main, sent once the plugin has mounted and is listening. */
export interface PluginReadyMessage {
  type: 'plugin-ready';
  /** Optional plugin identifier, e.g. 'publish-to-remote'. */
  pluginType?: string;
}

/** main → plugin, sent once after the plugin signals `plugin-ready`. */
export interface InitMessage {
  type: 'init';
  /**
   * Identifier the plugin validates/echoes. The publish plugin treats the handed
   * directory as its working dir, so this is informational (the active workspace
   * id, or the reserved output-dir id).
   */
  projectId: string;
  /**
   * Live handle to the shared output directory (the packaged-epub area).
   * Structured-cloneable across same-origin postMessage in Chromium — but
   * WebKit (iPadOS Safari) refuses to clone handles into iframes, so this
   * field is absent there and the plugin resolves its own handle from
   * `opfsDirPath` instead.
   */
  opfsDirHandle?: FileSystemDirectoryHandle;
  /**
   * OPFS path segments of the same directory, from
   * `navigator.storage.getDirectory()` — plain strings, cloneable everywhere.
   * Plugins are same-origin, so their iframe sees the same OPFS root and can
   * walk these segments to an equivalent handle when `opfsDirHandle` is
   * absent.
   */
  opfsDirPath?: string[];
  /**
   * The surface the host is mounting this frame for. Older plugins ignore it
   * and render their single UI.
   */
  surface?: PluginSurface;
}

/**
 * main → plugin, the ambient host environment the plugin inherits and mirrors on
 * its own document root. Sent after `plugin-ready` and re-sent on any change.
 * Extensible: add fields (e.g. a runtime mode) without breaking existing plugins,
 * which simply ignore keys they don't read.
 */
export interface ContextMessage {
  type: 'context';
  /** Active app theme; the plugin reflects it as `data-theme`. */
  theme: 'light' | 'dark';
  /** Active UI locale as a BCP 47 code (e.g. 'en', 'ar'); set as `lang`. */
  locale: string;
  /** Text direction derived from the locale; set as `dir`. */
  dir: 'ltr' | 'rtl';
  /**
   * The active locale's translation dictionary (English source string → localized
   * string), so the plugin can translate its own UI without its own catalog or
   * bundle. Optional for back-compat; absent → the plugin shows English source.
   */
  messages?: Record<string, string>;
  /**
   * The currently-open project's dc:identifier (urn:uuid), so the plugin can
   * outline the matching published rows. Optional / back-compat; absent → no
   * row is highlighted.
   */
  activeIdentifier?: string;
  /**
   * dc:identifiers of every book on this device, so the publish plugin can
   * tell a remote EPUB that is "known here" from one that can be imported.
   * Optional / back-compat; absent → nothing is known here.
   */
  knownIdentifiers?: string[];
  /**
   * Spine item id of the chapter the editor currently has open, so a panel
   * plugin can scope itself to that chapter's own content rather than the whole
   * book (the photo-regions panel lists the images this chapter renders).
   * Optional / back-compat; absent → the plugin falls back to book-wide.
   */
  activeChapterId?: string;
}

/** plugin → main, inserts a plain string at the active textarea's cursor. */
export interface InsertMessage {
  type: 'insert';
  content: string;
}

/**
 * plugin → main, asks the host to open the editor resource at `path` (a
 * container-relative path such as `OEBPS/Text/chapter.xhtml`). The host resolves
 * it to the relevant view; non-resolvable paths are ignored.
 */
export interface NavigateMessage {
  type: 'navigate';
  path: string;
}

/**
 * plugin → main, asks the host to open a packaged EPUB in the vendored reader
 * tab. The host owns the reader URL construction (the plugin iframe's own base
 * would resolve `read/` wrongly). Exactly one source field is set: `filename`
 * for a file in the shared output dir (the host reads the bytes itself), or
 * `url` for a remote object's public URL (handed to the reader to fetch —
 * subject to the remote allowing cross-origin reads).
 */
export interface ReadEpubMessage {
  type: 'read-epub';
  /** A file in the shared output dir. */
  filename?: string;
  /** A publicly fetchable EPUB URL (e.g. an R2 object). */
  url?: string;
}

/**
 * plugin → main, hands the host the bytes of an EPUB fetched from a
 * destination so the host imports it as a new book through its normal import
 * path (the plugin has the credentials; the host has the importer). With
 * `replace`, the identifier of a book here (the open one, or one on Books),
 * the bytes are a newer copy of that book instead: the host asks the author,
 * then replaces the book's contents in place (Update).
 */
export interface ImportEpubMessage {
  type: 'import-epub';
  requestId: string;
  filename: string;
  bytes: ArrayBuffer;
  replace?: string;
  /** With `replace`: the destination's name, for the host's question. */
  source?: string;
}

/**
 * main → plugin, the answer to `import-epub`: `imported` when the bytes became
 * a book here (new, or a fresh copy beside one with the same identifier),
 * `opened` when the author chose to open the copy already here instead,
 * `updated` when a `replace` request replaced the open book, `cancelled` when
 * the author declined it, `failed` when nothing was imported. `identifier` is the EPUB's
 * dc:identifier, when it has one.
 */
export interface ImportedMessage {
  type: 'imported';
  requestId: string;
  outcome: ImportOutcome;
  identifier?: string;
}

export type ImportOutcome = 'imported' | 'opened' | 'updated' | 'cancelled' | 'failed';

/** The host's side of `import-epub`: what happened, for the `imported` reply. */
export type ImportEpubHandler = (
  filename: string,
  bytes: ArrayBuffer,
  replace?: { identifier: string; source?: string }
) => Promise<{ outcome: ImportOutcome; identifier?: string }>;

/**
 * plugin → main, asks the host to show one of its own screens: the Published
 * page, or Settings opened on the Destinations section.
 */
export interface OpenMessage {
  type: 'open';
  target: 'published' | 'destinations';
}

/**
 * The OPFS path of a workspace's directory, as segments from the storage
 * root. This layout (`workspaces/<id>`) is the storage backend's stable
 * on-disk shape (see src/lib/storage/index.ts getWorkspaceDirectoryHandle);
 * it is part of this contract so plugins can resolve handles themselves
 * where handles can't ride postMessage.
 */
export function workspaceOpfsPath(workspaceId: string): string[] {
  return ['workspaces', workspaceId];
}

/**
 * Build an `init` message. Pass the handle where it can be cloned; hosts
 * catching a DataCloneError re-send with `opfsDirHandle` omitted and the
 * plugin walks `opfsDirPath` instead.
 */
export function createInitMessage(
  projectId: string,
  opfsDirHandle: FileSystemDirectoryHandle | undefined,
  opfsDirPath: string[],
  surface?: PluginSurface
): InitMessage {
  const message: InitMessage = { type: 'init', projectId, opfsDirHandle, opfsDirPath };
  if (surface) message.surface = surface;
  return message;
}

/** Build a `context` message carrying the inheritable host environment. */
export function createContextMessage(
  theme: 'light' | 'dark',
  locale: string,
  dir: 'ltr' | 'rtl',
  messages?: Record<string, string>,
  activeIdentifier?: string,
  activeChapterId?: string,
  knownIdentifiers?: string[]
): ContextMessage {
  const message: ContextMessage = {
    type: 'context',
    theme,
    locale,
    dir,
    messages,
    activeIdentifier,
    activeChapterId,
  };
  if (knownIdentifiers) message.knownIdentifiers = knownIdentifiers;
  return message;
}

/** Runtime guard: is this an `init` message carrying a usable directory handle? */
export function isInitMessage(value: unknown): value is InitMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'init' &&
    typeof (value as { projectId?: unknown }).projectId === 'string' &&
    'opfsDirHandle' in value &&
    (value as InitMessage).opfsDirHandle?.kind === 'directory'
  );
}

/** Runtime guard: is this a `context` message carrying a valid environment? */
export function isContextMessage(value: unknown): value is ContextMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'context' &&
    ((value as ContextMessage).theme === 'light' || (value as ContextMessage).theme === 'dark') &&
    typeof (value as { locale?: unknown }).locale === 'string' &&
    ((value as ContextMessage).dir === 'ltr' || (value as ContextMessage).dir === 'rtl')
  );
}

/** Runtime guard: is this the plugin's `plugin-ready` handshake? */
export function isPluginReadyMessage(value: unknown): value is PluginReadyMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'plugin-ready'
  );
}

/** Runtime guard: is this an `insert` message carrying a string payload? */
export function isInsertMessage(value: unknown): value is InsertMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'insert' &&
    typeof (value as { content?: unknown }).content === 'string'
  );
}

/** Runtime guard: is this a `navigate` message carrying a string path? */
export function isNavigateMessage(value: unknown): value is NavigateMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'navigate' &&
    typeof (value as { path?: unknown }).path === 'string'
  );
}

/** Runtime guard: is this a `read-epub` message carrying a filename or a URL? */
export function isReadEpubMessage(value: unknown): value is ReadEpubMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'read-epub' &&
    (typeof (value as { filename?: unknown }).filename === 'string' ||
      typeof (value as { url?: unknown }).url === 'string')
  );
}

/** Runtime guard: is this an `import-epub` request carrying a filename and bytes? */
export function isImportEpubMessage(value: unknown): value is ImportEpubMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'import-epub' &&
    typeof (value as { requestId?: unknown }).requestId === 'string' &&
    typeof (value as { filename?: unknown }).filename === 'string' &&
    (value as { bytes?: unknown }).bytes instanceof ArrayBuffer &&
    ['string', 'undefined'].includes(typeof (value as { replace?: unknown }).replace) &&
    ['string', 'undefined'].includes(typeof (value as { source?: unknown }).source)
  );
}

/**
 * plugin → main, asks the host to add a file the plugin made (a recorded audio
 * clip) to the open book's manifest. The host owns manifest writes; it answers
 * with `media-added` carrying the same `requestId`.
 */
export interface AddMediaMessage {
  type: 'add-media';
  /** Echoed in the reply so the plugin can match it. */
  requestId: string;
  /** Suggested file name; the host may add a suffix to keep it unique. */
  filename: string;
  mediaType: string;
  bytes: ArrayBuffer;
  /** Optional single subfolder inside the media type's folder, e.g. 'maps'. */
  folder?: string;
}

/**
 * main → plugin, the answer to `add-media`: the OPF-relative href the file
 * landed at, or why it was refused.
 */
export type MediaAddedMessage =
  | { type: 'media-added'; requestId: string; href: string }
  | { type: 'media-added'; requestId: string; error: string };

/** Runtime guard: is this an `add-media` message carrying a file? */
export function isAddMediaMessage(value: unknown): value is AddMediaMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'add-media' &&
    typeof (value as { requestId?: unknown }).requestId === 'string' &&
    typeof (value as { filename?: unknown }).filename === 'string' &&
    typeof (value as { mediaType?: unknown }).mediaType === 'string' &&
    (value as { bytes?: unknown }).bytes instanceof ArrayBuffer &&
    ((value as { folder?: unknown }).folder === undefined ||
      typeof (value as { folder?: unknown }).folder === 'string')
  );
}

/** Build the `media-added` reply: an href on success, an error message otherwise. */
export function createMediaAddedMessage(
  requestId: string,
  result: { href: string } | { error: string }
): MediaAddedMessage {
  return { type: 'media-added', requestId, ...result };
}

const OPEN_TARGETS: ReadonlySet<string> = new Set(['published', 'destinations']);

/** Runtime guard: is this an `open` message naming a host screen? */
export function isOpenMessage(value: unknown): value is OpenMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'open' &&
    typeof (value as { target?: unknown }).target === 'string' &&
    OPEN_TARGETS.has((value as { target: string }).target)
  );
}

/**
 * plugin → main, asks the host to lay out the open book with Paged.js, measure
 * it and gather its font and image files (src/lib/pdf/accessible-pdf.ts). The host
 * answers with `book-described` carrying the same `requestId`.
 */
export interface DescribeBookMessage {
  type: 'describe-book';
  requestId: string;
}

/**
 * main → plugin, the answer to `describe-book`: the page description
 * (src/lib/pdf/page-description.ts), one font file per description font and
 * one image file per description image, the author, and what is missing; or
 * why the book could not be described.
 */
export type BookDescribedMessage =
  | {
      type: 'book-described';
      requestId: string;
      description: unknown;
      fonts: ArrayBuffer[];
      /** One JPEG or PNG file per description image. */
      images: ArrayBuffer[];
      author?: string;
      missingFonts: string[];
      skippedChapterIds: string[];
    }
  | { type: 'book-described'; requestId: string; error: string };

/** Runtime guard: is this a `describe-book` request? */
export function isDescribeBookMessage(value: unknown): value is DescribeBookMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'describe-book' &&
    typeof (value as { requestId?: unknown }).requestId === 'string'
  );
}

/**
 * main → plugin (the publish plugin's Send surface): run epubcheck on the open
 * book's latest package, as its Validate button does, saving and publishing
 * the report the same way. Sent for the agent bridge's `seed_validate`
 * (process/BRIDGE_HANDOVER_TOOLS.md). Answered with `validated`.
 */
export interface ValidateMessage {
  type: 'validate';
  requestId: string;
}

/**
 * plugin → main, the answer to `validate`: the report (the shape
 * `validation-report.ts` reads), or why there is none (no package yet,
 * epubcheck failed).
 */
export type ValidatedMessage =
  | { type: 'validated'; requestId: string; report: ValidationReport }
  | { type: 'validated'; requestId: string; error: string };

/** Runtime guard: is this a `validated` answer? */
export function isValidatedMessage(value: unknown): value is ValidatedMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'validated' &&
    typeof (value as { requestId?: unknown }).requestId === 'string'
  );
}

/**
 * plugin → main (the publish plugin's Send surface): package the open book,
 * as the Share page's Package EPUB does, for the band's "Package and send".
 * Answered with `packaged`.
 */
export interface PackageMessage {
  type: 'package';
  requestId: string;
}

/** Runtime guard: is this a `package` request? */
export function isPackageMessage(value: unknown): value is PackageMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'package' &&
    typeof (value as { requestId?: unknown }).requestId === 'string'
  );
}

/**
 * main → plugin, the answer to `package`: the new package's filename in the
 * shared output directory, or why there is none.
 */
export type PackagedMessage =
  | { type: 'packaged'; requestId: string; filename: string }
  | { type: 'packaged'; requestId: string; error: string };

// --- Remote status (the publish plugin's `status` surface) -------------------
//
// Books mounts the publish plugin hidden, on the `status` surface, so the core
// can show what is on the author's destinations without a visible plugin
// frame (process/PAVED_REMOTE_WORKFLOW.md, steps 5 and 6). The plugin keeps
// the credentials and does the listing; the core caches what it reports.

/** This browser's last exchange of one book with one destination. */
export interface ExchangeRecord {
  key: string;
  direction: 'sent' | 'got';
  /** When, by this device's clock (ISO). */
  at: string;
  /** The destination's own time for the file (ISO), when known. */
  remoteModified?: string;
}

/** One book on a destination: its newest file there. */
export interface RemoteBook {
  /** The file's key on the destination. */
  key: string;
  identifier?: string;
  title: string;
  /** The destination's own time for the file (ISO). */
  sentAt: string;
  coverUrl?: string;
  /** A link to the file, for destinations that share links. */
  link?: string;
  /** A link that opens the file in a web reader, when one is set up. */
  readerLink?: string;
}

export type ShelfReach = 'ok' | 'sign-in' | 'reconnect' | 'unplugged' | 'error';

/**
 * plugin → main, on the `status` surface: the destinations (names only, no
 * listing) and this browser's exchange record, keyed by dc:identifier then
 * destination id. Sent when the surface starts and after any get.
 */
export interface RemoteStatusMessage {
  type: 'remote-status';
  destinations: { id: string; name: string }[];
  exchanges: Record<string, Record<string, ExchangeRecord>>;
}

/** plugin → main: one destination's listing, answering `list-shelves`. */
export interface RemoteShelfMessage {
  type: 'remote-shelf';
  remoteId: string;
  reach: ShelfReach;
  books: RemoteBook[];
}

/** main → plugin: list these destinations; each answers with `remote-shelf`. */
export interface ListShelvesMessage {
  type: 'list-shelves';
  remoteIds: string[];
}

/**
 * main → plugin: Get it on Books (or Update, with `replace`). The plugin
 * downloads the file and hands it over with `import-epub`, records the get,
 * then answers `got-book`.
 */
export interface GetBookMessage {
  type: 'get-book';
  requestId: string;
  remoteId: string;
  key: string;
  /** Update from a Books card: the identifier of the book here to replace. */
  replace?: string;
}

/** plugin → main, the answer to `get-book`. */
export interface GotBookMessage {
  type: 'got-book';
  requestId: string;
  outcome: ImportOutcome;
  error?: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export function isRemoteStatusMessage(value: unknown): value is RemoteStatusMessage {
  return (
    isObject(value) &&
    value.type === 'remote-status' &&
    Array.isArray(value.destinations) &&
    isObject(value.exchanges)
  );
}

export function isRemoteShelfMessage(value: unknown): value is RemoteShelfMessage {
  return (
    isObject(value) &&
    value.type === 'remote-shelf' &&
    typeof value.remoteId === 'string' &&
    typeof value.reach === 'string' &&
    Array.isArray(value.books)
  );
}

export function isGotBookMessage(value: unknown): value is GotBookMessage {
  return (
    isObject(value) &&
    value.type === 'got-book' &&
    typeof value.requestId === 'string' &&
    typeof value.outcome === 'string'
  );
}
