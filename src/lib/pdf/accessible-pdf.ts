/**
 * The core's half of the accessible PDF (process/ACCESSIBLE_PDF_PDFKIT.md): lay
 * out the whole book with Paged.js, exactly as Save as PDF does, in a frame off
 * screen; and have it measured into a page description, with the book's font and
 * image files gathered for it, by a file loaded for that (measure.ts). The accessible-pdf plugin writes the PDF from what this returns.
 */
import { BlobURLManager } from '../blob-url/blob-url-manager.js';
import type { FileStorageAPI } from '../storage/index.js';
import type { WorkspaceService, WorkspaceState } from '../services/workspace/workspace.service.js';
import type { PrintSettings } from '../services/settings/settings.service.js';
import { buildBookDocument } from './pdf-export.js';
import type { Measurements } from './measure.js';
import { applyRules, newNonce, type ScriptRules } from '../preview/script-policy.js';
import { translate } from '../i18n/index.js';
import { BOOK_FRAME_PATH, isBookServingAvailable } from '../book-server/book-server.js';

/** Where this build's measuring code is (build-scripts/pdf-measure.js). */
declare const __PDF_MEASURE__: string;

const DONE_MESSAGE = 'accessible-pdf-paged';
/**
 * A long book takes a while to paginate, and Firefox much longer than Chrome;
 * only when no page has been added for this long is something wrong.
 */
const STALL_TIMEOUT_MS = 60 * 1000;
/** Marks the book document written into the frame (see describeBook). */
const WRITE_STAMP = 'data-seed-render';
const WRITE_CHECK_MS = 250;
const MAX_REWRITES = 3;

/** `missingFonts`: the PDF can't be written without them. */
export interface BookDescription extends Measurements {
  author?: string;
  /** Chapters that could not be parsed and are not in the description. */
  skippedChapterIds: string[];
}

/** The measuring code, served beside the app and not part of it (measure.ts). */
async function loadMeasure(): Promise<typeof import('./measure.js')> {
  try {
    return await import(/* @vite-ignore */ new URL(__PDF_MEASURE__, document.baseURI).href);
  } catch (cause) {
    throw new Error(translate('The PDF plugin could not be loaded.'), { cause });
  }
}

/** Lay out the book, measure it and gather its fonts and images. */
export async function describeBook(
  workspace: WorkspaceState,
  fileStorage: FileStorageAPI,
  workspaceService: WorkspaceService,
  rules: ScriptRules,
  print?: PrintSettings
): Promise<BookDescription & { scriptsHeld: boolean }> {
  // First, so that a failure doesn't wait for the layout.
  const { measureBook } = await loadMeasure();
  const own = newNonce();
  const { master, skippedChapterIds, meta } = await buildBookDocument(
    workspace,
    workspaceService,
    print,
    { afterMode: 'message', doneMessage: DONE_MESSAGE, own }
  );

  const blobManager = new BlobURLManager({
    fileStorage,
    basePath: workspace.pathInfo.basePath,
    maxBlobURLs: 2000,
  });
  blobManager.setActiveWorkspace(workspace.id);
  blobManager.setHoldDocuments(rules.held);
  // Laid out in the app's own document at its real size, on screen but unseen:
  // a hidden frame isn't laid out, and the measuring needs the layout; Firefox
  // gives a frame out of view (or `visibility: hidden`) about two animation
  // frames a second, and Paged.js steps once a frame.
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  Object.assign(frame.style, {
    position: 'fixed',
    insetBlockStart: '0',
    insetInlineStart: '0',
    inlineSize: '1200px',
    blockSize: '900px',
    border: '0',
    opacity: '0',
    pointerEvents: 'none',
    zIndex: '-1',
  });
  try {
    await startFrame(frame);
    const finalDoc = await applyRules(await blobManager.processXHTMLForPreview(master), rules, own);
    const frameWindow = frame.contentWindow;
    if (!frameWindow || !frame.contentDocument) {
      throw new Error(translate('The book could not be laid out.'));
    }
    const write = () => {
      const doc = frame.contentDocument;
      if (!doc) return;
      doc.open();
      doc.write(finalDoc.html);
      doc.close();
      doc.documentElement?.setAttribute(WRITE_STAMP, '');
    };
    let rewrites = 0;
    let pages = 0;
    let progressAt = Date.now();
    // Every check: Firefox commits a new frame's initial about:blank late, and
    // it can replace the written book seconds into pagination with no event, so
    // a book that's gone is written again; and a layout that adds no page for
    // a while has stalled.
    const check = (fail: (error: Error) => void) => {
      const doc = frame.contentDocument;
      if (!doc?.documentElement?.hasAttribute(WRITE_STAMP)) {
        if (rewrites++ < MAX_REWRITES) write();
        progressAt = Date.now();
        return;
      }
      const count = doc.querySelectorAll('.pagedjs_page').length;
      if (count !== pages) {
        pages = count;
        progressAt = Date.now();
      } else if (Date.now() - progressAt > STALL_TIMEOUT_MS) {
        fail(new Error(translate('The book took too long to lay out.')));
      }
    };
    const paged = waitForMessage(frameWindow, DONE_MESSAGE, check);
    write();
    await paged;
    const frameDoc = frame.contentDocument;
    if (!frameDoc) throw new Error(translate('The book could not be laid out.'));

    // Before the cleanup below: the images are the frame's blob URLs.
    const measured = await measureBook(frameDoc, {
      title: meta.title?.trim() || '',
      unreadableImage: translate('An image in the book could not be read.'),
    });
    return {
      ...measured,
      author: meta.creator?.[0]?.name?.trim() || undefined,
      skippedChapterIds,
      scriptsHeld: finalDoc.found,
    };
  } finally {
    frame.remove();
    blobManager.cleanup();
  }
}

/**
 * Put the frame in the page, on the service worker's empty page when there is
 * a worker: in Chromium a frame that begins at about:blank is outside the
 * worker, so offline it can load neither Paged.js nor the PDF's fonts. Resolves
 * once that page has arrived, since a write before then would cancel it.
 * Exported for tests.
 */
export function startFrame(frame: HTMLIFrameElement): Promise<void> {
  if (!isBookServingAvailable()) {
    document.body.appendChild(frame);
    return Promise.resolve();
  }
  return new Promise(resolve => {
    frame.addEventListener('load', function onLoad() {
      if (frame.contentDocument?.URL === 'about:blank') return;
      frame.removeEventListener('load', onLoad);
      resolve();
    });
    frame.src = new URL(BOOK_FRAME_PATH, location.origin).href;
    document.body.appendChild(frame);
  });
}

/** Wait for `message` from `source`, running `check` meanwhile; it can fail the wait. */
function waitForMessage(
  source: Window,
  message: string,
  check: (fail: (error: Error) => void) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearInterval(timer);
      window.removeEventListener('message', onMessage);
    };
    const timer = setInterval(
      () =>
        check(error => {
          done();
          reject(error);
        }),
      WRITE_CHECK_MS
    );
    function onMessage(event: MessageEvent) {
      if (event.source !== source || event.data !== message) return;
      done();
      resolve();
    }
    window.addEventListener('message', onMessage);
  });
}
