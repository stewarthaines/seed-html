/**
 * Open a packaged EPUB in the vendored READ.html reader (public/read/ →
 * dist/read/), via its `?book=<url>` deep link.
 *
 * In a browser the reader opens as a new tab. In an installed PWA (standalone
 * display mode) a script-opened window renders without browser chrome — no tab
 * bar, no way back — so there the reader opens as an in-app overlay instead
 * (ReaderOverlay.svelte, driven by the `readerOverlayUrl` store below).
 *
 * HTTP-only, like PDF export and plugins: dist/read/ is unreachable from the
 * file:// single-file build, so gate any Read affordance on isHttpContext().
 */

import { writable } from 'svelte/store';
import { translate } from '../i18n/index.js';
import { queryValue } from './query-value';

/** True when the app is served over HTTP(S) — HTTP-only features may be offered. */
export function isHttpContext(): boolean {
  return typeof location !== 'undefined' && location.protocol !== 'file:';
}

/**
 * True when running as an installed app (home-screen PWA): the standard
 * display-mode media query, plus Safari's legacy `navigator.standalone`.
 */
function isStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    ('standalone' in navigator &&
      (navigator as Navigator & { standalone?: boolean }).standalone === true)
  );
}

/** The reader's address with the given EPUB as its book. */
function readerUrlFor(epubUrl: string): string {
  return new URL(`READ.html?book=${queryValue(epubUrl)}`, document.baseURI).href;
}

/**
 * The reader URL currently shown as an in-app overlay (standalone mode only);
 * null when no overlay is open. App.svelte renders ReaderOverlay from this.
 */
export const readerOverlayUrl = writable<string | null>(null);

/**
 * Open the reader tab for an EPUB that has still to be read from storage. Call it
 * directly from the click: the tab opens before `loadEpub` runs, because Safari
 * blocks a tab opened once the click has waited on something. Rejects if the tab is
 * blocked or the EPUB can't be read.
 *
 * The blob URL is deliberately never revoked: the reader tab fetches it after
 * this function returns, and it must stay resolvable for reloads of that tab.
 * It is released automatically when this document unloads.
 */
export async function openEpubInReader(loadEpub: () => Promise<Blob>): Promise<void> {
  if (isStandaloneDisplayMode()) {
    readerOverlayUrl.set(readerUrlFor(URL.createObjectURL(await loadEpub())));
    return;
  }
  const tab = window.open('', '_blank');
  if (!tab) {
    throw new Error(translate('Could not open the reader. Allow pop-ups for this site to read.'));
  }
  try {
    const blob = await loadEpub();
    // replace, so that Back in the reader doesn't lead to the empty page.
    if (!tab.closed) tab.location.replace(readerUrlFor(URL.createObjectURL(blob)));
  } catch (error) {
    tab.close();
    throw error;
  }
}

/**
 * Open the reader tab for an EPUB the reader can fetch itself — a blob URL, a
 * same-origin path, or a remote object's public URL. Cross-origin URLs work
 * only when the remote allows cross-origin reads (CORS).
 */
export function openEpubUrlInReader(url: string): void {
  const readerUrl = readerUrlFor(url);
  if (isStandaloneDisplayMode()) {
    readerOverlayUrl.set(readerUrl);
  } else {
    window.open(readerUrl, '_blank');
  }
}
