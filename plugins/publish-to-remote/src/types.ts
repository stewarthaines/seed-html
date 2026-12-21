import type { ValidationReport } from './epub-validation.js';
// Message types for main app <-> plugin communication

export type InitMessage = {
  type: 'init';
  projectId: string;
  /** Absent where handles can't be cloned into iframes (WebKit/iPadOS). */
  opfsDirHandle?: FileSystemDirectoryHandle;
  /** OPFS path segments to the same directory; the plugin walks these when
      the handle is absent (same origin, same OPFS root). */
  opfsDirPath?: string[];
  /** Which surface this frame shows (process/PUBLISH_REWORK.md). Absent → send. */
  surface?: PluginSurface;
};

export type PluginSurface = 'send' | 'published' | 'destinations' | 'status';

// main → plugin: ambient host environment the plugin inherits and applies to its
// own document root (theme, locale, direction). Sent on handshake and re-sent on
// any change. Mirrors src/lib/plugins/contract.ts (the plugin builds separately).
export type ContextMessage = {
  type: 'context';
  theme: 'light' | 'dark';
  locale: string;
  dir: 'ltr' | 'rtl';
  // The active locale's dictionary (English source → localized). Optional for
  // back-compat; the plugin falls back to the English source string when absent.
  messages?: Record<string, string>;
  // The open project's dc:identifier (urn:uuid); used to outline the matching
  // published rows. Absent → no row highlighted.
  activeIdentifier?: string;
  // dc:identifiers of every book on this device, so a remote EPUB can be told
  // apart as "known here" or importable. Absent → nothing is known here.
  knownIdentifiers?: string[];
};

// plugin → main: ask the host to open the editor resource at `path` (e.g. a
// content document flagged by epubcheck). The host resolves and navigates.
export type NavigateMessage = {
  type: 'navigate';
  path: string;
};

// plugin → main: ask the host to open a packaged EPUB in its vendored reader
// tab. The host owns the reader URL. Exactly one source field is set: a
// `filename` in the shared output dir, or a remote object's public `url`
// (fetched by the reader — subject to the remote allowing CORS reads).
export type ReadEpubMessage = {
  type: 'read-epub';
  filename?: string;
  url?: string;
};

// plugin → main: hand the host the bytes of an EPUB fetched from a
// destination; the host imports it as a new book through its normal path.
export type ImportEpubMessage = {
  type: 'import-epub';
  requestId: string;
  filename: string;
  bytes: ArrayBuffer;
  /** Update: the open book's identifier; the bytes replace its contents. */
  replace?: string;
  /** With `replace`: the destination's name, for the host's question. */
  source?: string;
};

// main → plugin: the answer to `import-epub`. Mirrors `ImportedMessage` in the
// host's src/lib/plugins/contract.ts: imported (a book here now), opened (the
// author opened the copy already here instead) or failed.
export type ImportedMessage = {
  type: 'imported';
  requestId: string;
  outcome: 'imported' | 'opened' | 'updated' | 'cancelled' | 'failed';
  identifier?: string;
};

// plugin → main: ask the host to show the Published page, or Settings opened
// on the Destinations section.
export type OpenMessage = {
  type: 'open';
  target: 'published' | 'destinations';
};

// main → plugin (Send surface): run epubcheck on the open book's latest
// package, as the Validate button does, and answer with the report. Mirrors
// `ValidateMessage` in the host's src/lib/plugins/contract.ts.
export type ValidateMessage = { type: 'validate'; requestId: string };

// plugin → main: the answer to `validate`.
export type ValidatedMessage =
  | { type: 'validated'; requestId: string; report: ValidationReport }
  | { type: 'validated'; requestId: string; error: string };

// plugin → main (Send surface): package the open book, for "Package and
// send". Mirrors `PackageMessage` in the host's src/lib/plugins/contract.ts.
export type PackageMessage = { type: 'package'; requestId: string };

// main → plugin: the answer to `package`, the new package's filename or why
// there is none.
export type PackagedMessage =
  | { type: 'packaged'; requestId: string; filename: string }
  | { type: 'packaged'; requestId: string; error: string };

// The `status` surface (Books, hidden): mirrors the remote-status messages in
// the host's src/lib/plugins/contract.ts.
export interface RemoteBook {
  key: string;
  identifier?: string;
  title: string;
  sentAt: string;
  coverUrl?: string;
  link?: string;
  readerLink?: string;
}

export type RemoteStatusMessage = {
  type: 'remote-status';
  destinations: { id: string; name: string }[];
  exchanges: Record<
    string,
    Record<
      string,
      {
        key: string;
        direction: 'sent' | 'got';
        at: string;
        remoteModified?: string;
      }
    >
  >;
};

export type RemoteShelfMessage = {
  type: 'remote-shelf';
  remoteId: string;
  reach: 'ok' | 'sign-in' | 'reconnect' | 'unplugged' | 'error';
  books: RemoteBook[];
};

export type ListShelvesMessage = { type: 'list-shelves'; remoteIds: string[] };

export type GetBookMessage = {
  type: 'get-book';
  requestId: string;
  remoteId: string;
  key: string;
  /** Update from a Books card: the identifier of the book here to replace. */
  replace?: string;
};

export type GotBookMessage = {
  type: 'got-book';
  requestId: string;
  outcome: ImportedMessage['outcome'];
  error?: string;
};

export type MainToPlugin =
  | InitMessage
  | ContextMessage
  | ValidateMessage
  | PackagedMessage
  | ImportedMessage
  | ListShelvesMessage
  | GetBookMessage;
export type PluginToMain =
  | NavigateMessage
  | ReadEpubMessage
  | ImportEpubMessage
  | OpenMessage
  | ValidatedMessage
  | PackageMessage;

// Remote Configuration and Objects

export interface S3RemoteConfig {
  id: string;
  name: string;
  type: 's3-compatible';
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
  publicUrlBase?: string;
  /** OPDS catalog filename. Unset → catalog.json (OPDS 2.0), falling back to
   * an existing catalog.xml (OPDS 1.2). The extension picks the format. */
  catalogFilename?: string;
  /** Web reader address with a `{url}` placeholder for an EPUB's public
   * link, e.g. https://readitinabook.com/READ.html?book={url}. Unset → no
   * reader link is offered. */
  readerLink?: string;
}

export interface WebDAVRemoteConfig {
  id: string;
  name: string;
  type: 'webdav';
  /** Full WebDAV folder URL (the authenticated endpoint), e.g.
   * https://host/remote.php/dav/files/user/books */
  url: string;
  username: string;
  password: string;
  /** Optional unauthenticated read URL base for public links (mirrors S3's
   * publicUrlBase). Falls back to `url` when unset. */
  publicUrlBase?: string;
  /** OPDS catalog filename. Unset → catalog.json (OPDS 2.0), falling back to
   * an existing catalog.xml (OPDS 1.2). The extension picks the format. */
  catalogFilename?: string;
  /**
   * Route requests through the app's same-origin `/dav` proxy (for WebDAV
   * servers that don't send CORS headers). Defaults to on when the app is
   * served over http(s) and a proxy is present; set false to talk to the
   * server directly (keeps credentials off the app host, needs server CORS).
   */
  routeViaProxy?: boolean;
  /** Web reader address with a `{url}` placeholder for an EPUB's public
   * link, e.g. https://readitinabook.com/READ.html?book={url}. Unset → no
   * reader link is offered. */
  readerLink?: string;
}

export interface SolidRemoteConfig {
  id: string;
  name: string;
  type: 'solid';
  /** The Solid provider the account signs in with, e.g. https://solidcommunity.net/ */
  oidcIssuer: string;
  /** Who the destination writes as. The sign-in itself (tokens, DPoP key)
   * lives in the plugin's IndexedDB, keyed by issuer + WebID, not here. */
  webId: string;
  /** The pod folder (an LDP container, slash-terminated) books are sent to. */
  containerUrl: string;
  /** OPDS catalog filename. Unset → catalog.json (OPDS 2.0), falling back to
   * an existing catalog.xml (OPDS 1.2). */
  catalogFilename?: string;
  /** Web reader address with a `{url}` placeholder for an EPUB's public
   * link, e.g. https://readitinabook.com/READ.html?book={url}. Unset → no
   * reader link is offered. */
  readerLink?: string;
}

/**
 * A remoteStorage account (draft-dejong-remotestorage) as a destination:
 * everything goes under `/public/<category>/`, written with a bearer token
 * granted for that category. The token lives in the plugin's IndexedDB
 * (remotestorage-token.ts), keyed by address and category, not here.
 * Not yet a member of `RemoteConfig` (process/REMOTESTORAGE_DESTINATION.md, step 3).
 */
export interface RemoteStorageRemoteConfig {
  id: string;
  name: string;
  type: 'remotestorage';
  /** The user address signed in with, e.g. name@5apps.com. */
  address: string;
  /** The storage root WebFinger gave, without a trailing slash. */
  storageRoot: string;
  /** The OAuth authorization URL WebFinger gave. */
  authUrl: string;
  /** The category the grant covers; files go under /public/<category>/. */
  category: string;
  /** OPDS catalog filename. Unset → catalog.json (OPDS 2.0), falling back to
   * an existing catalog.xml (OPDS 1.2). */
  catalogFilename?: string;
  /** Web reader address with a `{url}` placeholder for an EPUB's public
   * link, e.g. https://readitinabook.com/READ.html?book={url}. Unset → no
   * reader link is offered. */
  readerLink?: string;
}

export interface DeviceRemoteConfig {
  id: string;
  name: string;
  type: 'device';
  /** What the volume sniff identified (drives labels and copy). */
  deviceKind: 'kobo' | 'generic';
  /** Volume name as picked (e.g. "KOBOeReader"). */
  volumeLabel: string;
  /** Folder on the volume to write into; '' = volume root. */
  targetFolder: string;
  /** Human detail from the sniff, e.g. "Kobo · firmware 4.38.23697". */
  detail?: string;
}

export type RemoteConfig =
  | S3RemoteConfig
  | WebDAVRemoteConfig
  | SolidRemoteConfig
  | DeviceRemoteConfig;

export interface RemotesStore {
  remotes: RemoteConfig[];
  activeRemoteId: string | null;
}

/** The remote types that can host an OPDS catalog (a reader's filesystem
 *  has no feed). */
export type CatalogRemoteConfig =
  | S3RemoteConfig
  | WebDAVRemoteConfig
  | SolidRemoteConfig;

/** A catalog entry as read back from a destination's feed. */
export interface CatalogEntry {
  href: string;
  identifier?: string;
  title?: string;
  /** Everything the feed says about the book, in sidecar form. A write carries
   *  this forward for books this browser holds no sidecar for. */
  meta?: CatalogEntryMeta;
}

export interface S3Credentials {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  region?: string;
  publicUrlBase?: string;
}

export interface S3Object {
  key: string;
  size: number;
  lastModified: string;
  /** The destination's version tag for the file, where its listing gives one
   *  (remoteStorage). Not yet used: kept for conditional writes. */
  etag?: string;
}

// Rich metadata for an OPDS entry, read from the per-EPUB `<base>.json` sidecar
// written by the host at packaging time. Mirrors the host's PublishSidecar
// (the plugin builds separately, so the type is redeclared here), plus the
// thumbnail resolved to an inline data: URI.
export interface CatalogEntryMeta {
  title?: string;
  authors?: string[];
  description?: string;
  language?: string;
  publisher?: string;
  issued?: string;
  identifier?: string;
  subjects?: string[];
  /** Raw bytes of the sibling `<base>.thumb.png`, uploaded to the remote so the
   *  feed can reference a resolvable URL (most OPDS clients ignore data: URIs). */
  thumbnailBytes?: ArrayBuffer;
  /** Resolvable URL of the hosted thumbnail, set once uploaded. */
  thumbnailUrl?: string;
  /** Accessibility metadata (schema.org tokens, verbatim from the book's OPF). */
  accessibility?: {
    accessMode?: string[];
    /** Each entry is ONE sufficient combination, comma-separated ("textual,visual"). */
    accessModeSufficient?: string[];
    feature?: string[];
    hazard?: string[];
    summary?: string;
    conformsTo?: string;
    certifiedBy?: string;
  };
}
