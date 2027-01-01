/**
 * Blob URL Manager - Core Implementation
 *
 * Converts manifest items from storage into blob URLs and substitutes them
 * in XHTML content for preview iframe usage. Includes OPFS optimization
 * for zero-copy blob creation.
 *
 * Concurrency Note: This manager is designed for serial usage where blob URL
 * creation calls are made sequentially. Concurrent calls for the same resource
 * may result in duplicate blob URLs. The primary usage through XHTML processing
 * naturally serializes calls by iterating through DOM elements.
 */

import { canCarryScript, getMimeType } from '../utils/mime-types.js';
import {
  convertXHTMLPathToManifestPath,
  dirOfPath,
  manifestHrefToPath,
  relativePathFrom,
  resolveRelativePath,
} from '../epub/path-utils.js';
import type { FileStorageAPI } from '../storage/index.js';
import type { BlobURLManagerConfig, BlobURLRegistry } from './types.js';
import { BlobURLError, BlobURLCapacityError, XHTMLProcessingError } from './types.js';
import { deferParserBlockingScripts } from './utils.js';

/** SVG <image xlink:href> lives in this namespace; attribute selectors can't name it. */
const XLINK_NS = 'http://www.w3.org/1999/xlink';

/**
 * The element's xlink:href, or null. Guarded: the namespace methods are
 * universal in browsers, but the unit-test DOM lacks them on HTML elements.
 */
function xlinkHref(element: Element): string | null {
  if (typeof element.getAttributeNS !== 'function') return null;
  return element.getAttributeNS(XLINK_NS, 'href');
}

/** Elements that load a file as an image, media, script or stylesheet, where a
 *  page or SVG runs nothing. */
const SHOWN_AS_RESOURCE = new Set(['img', 'image', 'video', 'audio', 'script', 'link']);

export class BlobURLManager {
  private activeWorkspaceId: string | null = null;
  private registry: BlobURLRegistry;
  private fileStorage: FileStorageAPI;
  private basePath: string;
  private supportsDirectBlobs: boolean;
  private onCapacityReached?: () => void;
  // A zero-copy blob is a snapshot of the OPFS file: once the file is
  // rewritten (an extension added again, a file replaced over the bridge) the
  // browser refuses to read it, and a fetch from the preview fails. Each such
  // blob keeps its file's stamp, and a cached URL whose file has changed since
  // is made afresh.
  private snapshots = new Map<string, string>();
  // The files the documents being processed refer to. When the last of them is
  // done, every other URL is released, so the registry holds what is on show
  // rather than everything shown since the book was opened.
  private inUse = new Set<string>();
  private processing = 0;
  // The files each stylesheet names, which go unmentioned when the sheet
  // itself comes from the registry.
  private stylesheetFiles = new Map<string, Set<string>>();

  constructor(config: BlobURLManagerConfig) {
    this.fileStorage = config.fileStorage;
    this.basePath = config.basePath;
    this.onCapacityReached = config.onCapacityReached;

    // Initialize registry
    this.registry = {
      urls: new Map<string, string>(),
      created: new Map<string, Date>(),
      count: 0,
      maxCount: config.maxBlobURLs || 100,
    };

    // Cache backend capability detection
    this.supportsDirectBlobs = this.fileStorage.supportsDirectBlobURLs();
  }

  /**
   * Set the active workspace and clean up previous workspace blob URLs
   */
  setActiveWorkspace(workspaceId: string): void {
    if (this.activeWorkspaceId !== workspaceId) {
      this.cleanup(); // Clean up previous workspace URLs
      this.activeWorkspaceId = workspaceId;
    }
  }

  /**
   * Update the OPF base path used to resolve manifest hrefs to storage paths.
   * Imported EPUBs don't always live under "OEBPS/" (the path is whatever
   * container.xml points to), so callers set it from workspace.pathInfo.basePath.
   */
  setBasePath(basePath: string): void {
    this.basePath = basePath;
  }

  /**
   * The container path of the document whose references are being
   * rewritten (e.g. `EPUB/xhtml/raw/ch1.xhtml`), so they resolve against its
   * own directory as EPUB requires. Null means the caller has not said, and
   * references are read with the SEED layout's one-level shortcut.
   */
  private documentPath: string | null = null;

  setDocumentPath(path: string | null): void {
    this.documentPath = path;
  }

  /**
   * For a book whose scripts are held (process/SCRIPT_EXPOSURE.md): a page or
   * SVG of the book gets no blob address where it would open as a document of
   * its own. Such a document has the app's origin, and WebKit runs its scripts
   * whatever the policy of the page that shows it.
   */
  private holdDocuments = false;

  setHoldDocuments(hold: boolean): void {
    this.holdDocuments = hold;
  }

  /** Whether this attribute would open the file as a document that can run script. */
  private opensHeldDocument(element: Element, attr: string, manifestPath: string): boolean {
    if (!this.holdDocuments || !canCarryScript(this.getMimeType(manifestPath))) return false;
    return attr === 'data-src' || !SHOWN_AS_RESOURCE.has(element.localName.toLowerCase());
  }

  /**
   * A reference written in the current document (or in the file at
   * `fromManifestPath`, for a stylesheet's url()) as the manifest-relative
   * path the registry is keyed by.
   */
  private manifestPathFor(href: string, fromManifestPath?: string): string {
    const fromDir = fromManifestPath
      ? dirOfPath(manifestHrefToPath(this.basePath, fromManifestPath))
      : this.documentPath
        ? dirOfPath(this.documentPath)
        : null;
    if (fromDir === null) return convertXHTMLPathToManifestPath(href);
    return relativePathFrom(this.basePath, resolveRelativePath(fromDir, href));
  }

  /**
   * Create blob URL for a file using optimal backend path
   *
   * Note: This method is designed for serial usage (one call at a time per resource).
   * Concurrent calls for the same resource may result in duplicate blob URLs and
   * multiple file fetches. In practice, calls are serialized through the XHTML
   * processing pipeline which loops through elements sequentially.
   */
  async createBlobURL(filePath: string): Promise<string> {
    this.markInUse(filePath);

    // Check if already cached
    const cached = this.registry.urls.get(filePath);
    if (cached) {
      if (!(await this.isStaleSnapshot(filePath))) return cached;
      this.revokeBlobURL(cached);
    }

    // At the limit, give up what the documents in hand do not use.
    if (this.isAtCapacity() && this.processing > 0) this.releaseUnused();
    if (this.isAtCapacity()) {
      this.onCapacityReached?.();
      throw new BlobURLCapacityError(this.registry.count, this.registry.maxCount);
    }

    if (!this.activeWorkspaceId) {
      throw new BlobURLError('No active workspace set', 'NO_WORKSPACE');
    }

    // Resolve to full workspace path
    const resolvedPath = this.resolveManifestPath(filePath);

    try {
      let blobURL: string;

      // Check if this is a CSS file that needs font URL processing
      const isCSSFile = filePath.toLowerCase().endsWith('.css');

      if (this.supportsDirectBlobs && !isCSSFile) {
        // OPFS: Zero-copy approach (only for non-CSS files)
        const file = await this.fileStorage.getFile(this.activeWorkspaceId, resolvedPath);
        const mimeType = this.getMimeType(filePath);
        const correctedFile = new File([file], file.name, { type: mimeType });
        blobURL = URL.createObjectURL(correctedFile);
        this.snapshots.set(filePath, snapshotStamp(file));
      } else {
        // IndexedDB approach OR CSS processing
        let content: ArrayBuffer;

        if (isCSSFile) {
          // CSS files: read as text, rewrite their url() references, then
          // convert back to ArrayBuffer
          const textContent = await this.fileStorage.readTextFile(
            this.activeWorkspaceId,
            resolvedPath
          );
          // url() in a stylesheet is relative to the stylesheet.
          const processedCSS = await this.processCSSURLs(textContent, filePath);
          const uint8Array = new TextEncoder().encode(processedCSS);
          content = uint8Array.buffer as ArrayBuffer;
        } else {
          // Non-CSS files: read as binary
          content = await this.fileStorage.readFile(this.activeWorkspaceId, resolvedPath);
        }

        const mimeType = this.getMimeType(filePath);
        const blob = new Blob([content], { type: mimeType });
        blobURL = URL.createObjectURL(blob);
      }

      // Register for cleanup
      this.addToRegistry(filePath, blobURL);

      return blobURL;
    } catch (error) {
      throw new BlobURLError(
        `Failed to create blob URL for ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
        'CREATION_FAILED'
      );
    }
  }

  /**
   * Process XHTML content and substitute relative URLs with blob URLs.
   *
   * Accepts either the serialized document or an already-parsed Document (the
   * render pipeline parses the chapter once and shares it — see
   * process/CHAPTER_SWITCH_PERFORMANCE.md). A passed Document is mutated in
   * place (asset URLs swapped for blob URLs) and serialized.
   *
   * Afterwards, blob URLs the document does not use are released.
   */
  async processXHTMLForPreview(xhtmlContent: string | Document): Promise<string> {
    // Documents can overlap (a read-only book's chapters load unqueued), so
    // what each uses is kept until all are done.
    if (this.processing === 0) this.inUse.clear();
    this.processing++;
    let processed = false;

    try {
      let doc: Document;
      if (typeof xhtmlContent === 'string') {
        // Parse XHTML with DOMParser
        const parser = new DOMParser();
        doc = parser.parseFromString(xhtmlContent, 'application/xhtml+xml');

        // Check for parsing errors
        if (doc.documentElement && doc.documentElement.tagName === 'parsererror') {
          throw new XHTMLProcessingError('Invalid XHTML content');
        }
      } else {
        doc = xhtmlContent;
      }

      // Find all asset references
      const assetElements = this.findAssetElements(doc);

      // Process each asset element sequentially
      // This serialized loop is the typical usage pattern for createBlobURL calls
      for (const element of assetElements) {
        await this.processAssetElement(element);
      }

      // Resources referenced from an inline `style` attribute, which the
      // attribute-based pass above cannot see.
      await this.processInlineStyleURLs(doc);

      // Preview documents are written into the iframe with document.write(); a
      // parser-blocking script there can strand the write before <body>.
      deferParserBlockingScripts(doc);

      // Serialize back to string
      const serializer = new XMLSerializer();
      const serialized = serializer.serializeToString(doc);
      processed = true;
      return serialized;
    } catch (error) {
      if (error instanceof BlobURLError) {
        throw error;
      }
      throw new XHTMLProcessingError(
        `XHTML processing failed: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error : new Error(String(error))
      );
    } finally {
      this.processing--;
      // A document that failed never replaced the one on show.
      if (processed && this.processing === 0) this.releaseUnused();
    }
  }

  /** Note a file, and the files it names if it is a stylesheet, as in use. */
  private markInUse(filePath: string): void {
    if (this.inUse.has(filePath)) return;
    this.inUse.add(filePath);
    for (const named of this.stylesheetFiles.get(filePath) ?? []) this.markInUse(named);
  }

  /** Release the blob URLs of files the processed documents do not use. */
  private releaseUnused(): void {
    for (const [filePath, blobURL] of [...this.registry.urls]) {
      if (!this.inUse.has(filePath)) this.revokeBlobURL(blobURL);
    }
  }

  /**
   * Revoke a specific blob URL
   */
  revokeBlobURL(url: string): void {
    URL.revokeObjectURL(url);
    this.removeFromRegistry(url);
  }

  /**
   * Revoke blob URL by manifest href (invalidate cache for updated files)
   */
  revokeFileBlob(manifestHref: string): void {
    const blobURL = this.registry.urls.get(manifestHref);
    if (blobURL) {
      this.revokeBlobURL(blobURL); // Use existing method
    }
  }

  /**
   * Clean up all blob URLs for current workspace
   */
  cleanup(): void {
    // Revoke all blob URLs
    for (const blobURL of this.registry.urls.values()) {
      URL.revokeObjectURL(blobURL);
    }

    // Clear registry
    this.registry.urls.clear();
    this.registry.created.clear();
    this.snapshots.clear();
    this.stylesheetFiles.clear();
    this.registry.count = 0;
  }

  /**
   * Get MIME type for file extension
   */
  getMimeType(filePath: string): string {
    return getMimeType(filePath);
  }

  /**
   * Check if URL is a relative resource path
   */
  isResourcePath(href: string): boolean {
    return (
      !href.startsWith('http') &&
      !href.startsWith('data:') &&
      !href.startsWith('blob:') &&
      !href.startsWith('/') && // Absolute paths
      !href.startsWith('ftp:') &&
      !href.startsWith('mailto:') &&
      !href.startsWith('tel:') &&
      !href.startsWith('file:') &&
      !href.startsWith('about:') &&
      !href.startsWith('javascript:') &&
      !href.startsWith('//') && // Protocol-relative URLs
      href.trim().length > 0
    );
  }

  /**
   * Get current blob URL count
   */
  getBlobURLCount(): number {
    return this.registry.count;
  }

  /**
   * Check if at capacity
   */
  isAtCapacity(): boolean {
    return this.registry.count >= this.registry.maxCount;
  }

  /**
   * Resolve manifest item href to full workspace path
   */
  private resolveManifestPath(href: string): string {
    // Against the OPF directory, dot segments collapsed: a manifest may
    // reach beside or above the OPF (`../_kmeta/config.js`).
    return manifestHrefToPath(this.basePath, href);
  }

  /**
   * Find all asset elements in XHTML document
   */
  private findAssetElements(doc: Document): Element[] {
    const elements: Element[] = [];

    // Asset selectors from types.ts
    const selectors = [
      'script[src]',
      'link[href]',
      'a[href]',
      'audio[src]',
      'video[src]',
      'video[poster]',
      'img[src]',
      'object[data]',
      'image[href]', // SVG
      '*[data-src]',
    ];

    for (const selector of selectors) {
      const found = doc.querySelectorAll(selector);
      elements.push(...Array.from(found));
    }

    // SVG <image xlink:href>: the form reading systems have always resolved,
    // and the one foliate-based readers rewrite (they skip a namespaced href
    // when a plain one is present, so content carries xlink:href alone). An
    // attribute selector cannot name the namespace here; filter by hand.
    for (const image of Array.from(doc.querySelectorAll('image'))) {
      if (!image.hasAttribute('href') && xlinkHref(image) !== null) {
        elements.push(image);
      }
    }

    return elements;
  }

  /**
   * Rewrite `url()` references inside inline `style` attributes.
   *
   * findAssetElements only matches attributes that hold a bare path — src,
   * href, data, poster — so a resource named from CSS is invisible to it. A
   * stylesheet's url() is already rewritten when the sheet is blobbed; without
   * this, the same declaration written inline is not, and the asset 404s. That
   * fails in the worst direction: the preview and the generated PDF show a gap
   * while real reading systems render it correctly, so the preview lies about
   * the package. A cropped region positioned with `background-image` is the
   * case that surfaced it.
   */
  private async processInlineStyleURLs(doc: Document): Promise<void> {
    for (const element of Array.from(doc.querySelectorAll('[style]'))) {
      const style = element.getAttribute('style');
      // Cheap guard: only pay the regex cost for styles that name a resource.
      if (!style || !style.includes('url(')) continue;
      const processed = await this.processCSSURLs(style);
      if (processed !== style) element.setAttribute('style', processed);
    }
  }

  /**
   * Process a single asset element.
   *
   * Every file attribute on the element is rewritten, not only the first: a
   * video's src and poster, or an image whose data-src names a second file for
   * a book script, each need a working URL or the preview shows less than the
   * packaged book. The first attribute found (in the order below) is the
   * element's primary file: it alone gets data-source-href and the
   * missing-file treatment. A missing secondary file is stamped
   * data-seed-missing but never replaces a working primary with an error icon.
   */
  private async processAssetElement(element: Element): Promise<void> {
    // A namespaced xlink:href (SVG <image>) is read and written through the
    // namespace API; 'xlink:href' is a label. It counts only without a plain
    // href, which is the one reading systems prefer.
    const attrs = ['src', 'href', 'data', 'poster', 'data-src'].filter(attr =>
      element.hasAttribute(attr)
    );
    if (!element.hasAttribute('href') && xlinkHref(element) !== null) attrs.push('xlink:href');

    for (const [index, attr] of attrs.entries()) {
      await this.processAssetAttribute(element, attr, index === 0);
    }
  }

  /**
   * Rewrite one file attribute of an asset element to a blob URL.
   */
  private async processAssetAttribute(
    element: Element,
    attr: string,
    primary: boolean
  ): Promise<void> {
    const xlink = attr === 'xlink:href';
    const href = xlink ? xlinkHref(element) : element.getAttribute(attr);
    if (!href || !this.isResourcePath(href)) {
      return; // Skip non-relative URLs (including ones already rewritten)
    }

    try {
      // The reference as a manifest path, resolved against the document.
      const manifestPath = this.manifestPathFor(href);
      if (this.opensHeldDocument(element, attr, manifestPath)) return;
      const blobURL = await this.createBlobURL(manifestPath);
      if (xlink) element.setAttributeNS(XLINK_NS, 'xlink:href', blobURL);
      else element.setAttribute(attr, blobURL);
      // Keep the manifest href discoverable on the element (the blob URL erases
      // it): the preview's click-to-source uses it to find the source reference.
      // Display-only documents (preview iframe, print window) — never persisted.
      if (primary) element.setAttribute('data-source-href', manifestPath);
    } catch (error) {
      if (primary) {
        this.handleMissingAsset(element, href, error as Error);
      } else if (element.tagName.toLowerCase() !== 'a') {
        // Same stamp and exclusion as handleMissingAsset, without its error icon.
        element.setAttribute('data-seed-missing', this.manifestPathFor(href));
      }
    }
  }

  /**
   * Handle missing or failed asset processing
   */
  private handleMissingAsset(element: Element, href: string, _error: Error): void {
    const tagName = element.tagName.toLowerCase();
    const manifestPath = this.manifestPathFor(href);
    const resolvedPath = this.resolveManifestPath(manifestPath);

    // Stamp the failure on the element so the preview can tell the author which
    // files are missing. A console warning reaches the developer, not the person
    // whose book has a broken reference. Display-only documents (preview iframe,
    // print window) — never persisted, same contract as data-source-href.
    //
    // Anchors are excluded, matching the no-special-handling branch below: a
    // chapter-to-chapter link (`recordings.xhtml`) is written relative to
    // OEBPS/Text/, so it never resolves against the manifest root and never
    // needs to — the reading system resolves it in the packaged book. Reporting
    // those as missing files would flag every internal link in the book.
    if (tagName !== 'a') element.setAttribute('data-seed-missing', manifestPath);

    // Visual assets get error icons
    if (['img', 'video', 'audio', 'object', 'image'].includes(tagName)) {
      console.warn(`Missing image: ${resolvedPath} (referenced by <${tagName}> element)`);

      // Set error icon and descriptive alt text
      if (!element.hasAttribute('href') && xlinkHref(element) !== null) {
        element.setAttributeNS(XLINK_NS, 'xlink:href', this.getErrorIconSVG());
      } else {
        const attr = element.hasAttribute('src')
          ? 'src'
          : element.hasAttribute('href')
            ? 'href'
            : 'data';
        element.setAttribute(attr, this.getErrorIconSVG());
      }
      element.setAttribute('alt', `Missing: ${href}`);
    }
    // Non-visual assets preserve original URL
    else if (['script', 'link'].includes(tagName)) {
      console.warn(`Missing asset: ${resolvedPath} (referenced by <${tagName}> element)`);
      // Leave original URL - will show 404
    }
    // Navigation elements get no special handling
  }

  /**
   * Get error icon SVG data URL
   */
  private getErrorIconSVG(): string {
    return `data:image/svg+xml,${encodeURIComponent(`
      <svg width="24" height="24" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="10" fill="#f44336" stroke="#d32f2f"/>
        <text x="12" y="16" text-anchor="middle" fill="white" font-size="12">!</text>
      </svg>
    `)}`;
  }

  /**
   * Add blob URL to registry for cleanup tracking
   */
  /**
   * Whether a cached zero-copy blob's file has changed (or gone) since the
   * blob was made. Blobs made from a copy of the content never go stale.
   * Reads the file's metadata only: on the worker backend, getFile would
   * read every byte of the file on every cache hit.
   */
  private async isStaleSnapshot(filePath: string): Promise<boolean> {
    const stamp = this.snapshots.get(filePath);
    if (stamp === undefined || !this.activeWorkspaceId) return false;
    try {
      const info = await this.fileStorage.getFileInfo(
        this.activeWorkspaceId,
        this.resolveManifestPath(filePath)
      );
      return stampOf(info.lastModified.getTime(), info.size) !== stamp;
    } catch {
      return true;
    }
  }

  private addToRegistry(filePath: string, blobURL: string): void {
    this.registry.urls.set(filePath, blobURL);
    this.registry.created.set(filePath, new Date());
    this.registry.count++;
  }

  /**
   * Remove blob URL from registry
   */
  private removeFromRegistry(blobURL: string): void {
    // Find and remove by blob URL value
    for (const [filePath, url] of this.registry.urls.entries()) {
      if (url === blobURL) {
        this.registry.urls.delete(filePath);
        this.registry.created.delete(filePath);
        this.snapshots.delete(filePath);
        this.stylesheetFiles.delete(filePath);
        this.registry.count--;
        break;
      }
    }
  }

  /**
   * Rewrite every workspace-relative `url()` in a chunk of CSS to a blob URL.
   *
   * Used for two kinds of CSS: the text of a stylesheet being blobbed, and the
   * value of an inline `style` attribute (see processInlineStyleURLs). Fonts
   * were the original case, but nothing here is font-specific — a
   * `background-image` resolves the same way.
   */
  private async processCSSURLs(cssContent: string, fromManifestPath?: string): Promise<string> {
    // Regex to match url() patterns: url('path'), url("path"), url(path)
    const urlPattern = /url\(\s*(['"]?)(.*?)\1\s*\)/g;
    let processedCSS = cssContent;
    const matches = Array.from(cssContent.matchAll(urlPattern));

    for (const match of matches) {
      const fullMatch = match[0]; // Complete url(...) expression
      const quote = match[1]; // Quote character (' or " or empty)
      const url = match[2]; // The actual URL

      // Skip if not a resource path (absolute URLs, data URLs, etc.)
      if (!this.isResourcePath(url)) {
        continue;
      }

      try {
        // The url() as a manifest path: relative to the stylesheet it is in,
        // or to the document for an inline style.
        const manifestPath = this.manifestPathFor(url, fromManifestPath);

        // Create blob URL for the font file (recursive call but for non-CSS file)
        // createBlobURL() will handle path resolution internally
        const blobURL = await this.createBlobURL(manifestPath);
        if (fromManifestPath) {
          const named = this.stylesheetFiles.get(fromManifestPath) ?? new Set<string>();
          this.stylesheetFiles.set(fromManifestPath, named.add(manifestPath));
        }

        // Replace the URL in CSS while preserving quotes and syntax
        const replacement = `url(${quote}${blobURL}${quote})`;
        processedCSS = processedCSS.replace(fullMatch, replacement);
      } catch (error) {
        // Log CSS URL processing errors but don't break the whole CSS
        console.warn(`Failed to process CSS url(${url}):`, error);
      }
    }

    return processedCSS;
  }
}

// What identifies one version of a stored file: its modification time and size.
function stampOf(lastModified: number, size: number): string {
  return `${lastModified}:${size}`;
}

function snapshotStamp(file: File): string {
  return stampOf(file.lastModified, file.size);
}
