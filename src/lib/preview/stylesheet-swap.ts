/**
 * Preview hot reload, phase 1 (process/PREVIEW_HOT_RELOAD.md): when a render
 * differs from the previous one only in stylesheet hrefs (a CSS file was
 * edited, so its blob URL changed), swap those stylesheets in the live preview
 * instead of rewriting the document. The page keeps its scroll position, its
 * playing media and everything its scripts built.
 */
import type { StylesheetSwap } from './patch-plan';

/** How long an old stylesheet may stay if its replacement never reports
 *  `load` or `error`: long enough for a blob, short enough that two sheets
 *  are never both applied for long. */
const OLD_SHEET_TIMEOUT_MS = 3000;

function liveStylesheet(doc: Document, href: string): HTMLLinkElement | null {
  for (const link of doc.querySelectorAll<HTMLLinkElement>('link')) {
    if (
      link.getAttribute('href') === href &&
      (link.getAttribute('rel') ?? '').toLowerCase().includes('stylesheet')
    )
      return link;
  }
  return null;
}

/**
 * Apply the swaps to the live document. The new sheet goes in beside the old
 * one, and the old one leaves once the new one has loaded, so the page never
 * shows unstyled in between. Returns false, changing nothing, when any old
 * sheet is not in the live document: the caller then rewrites as before.
 */
export function swapStylesheets(doc: Document, swaps: StylesheetSwap[]): boolean {
  const pairs = swaps.map(swap => ({
    live: liveStylesheet(doc, swap.oldLink.getAttribute('href') ?? ''),
    href: swap.newHref,
  }));
  if (pairs.some(pair => !pair.live)) return false;
  for (const { live, href } of pairs) {
    const old = live!;
    const next = old.cloneNode(false) as HTMLLinkElement;
    next.setAttribute('href', href);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const retire = () => {
      clearTimeout(timer);
      old.remove();
    };
    next.addEventListener('load', retire, { once: true });
    next.addEventListener('error', retire, { once: true });
    timer = setTimeout(retire, OLD_SHEET_TIMEOUT_MS);
    old.after(next);
  }
  return true;
}
