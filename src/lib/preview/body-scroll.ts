/**
 * Pages that start at their right edge, in the built-in preview: vertical text,
 * and right-to-left text. Safari on iPad mishandles such a page inside a frame
 * when the page itself scrolls sideways: it draws nothing of a vertical chapter,
 * and falters on an Arabic one with a table wider than the screen (seen
 * 2027-01-02; Safari's engine on other systems is fine). Scrolling the page's
 * body in place of the page itself avoids it, so every browser's preview does.
 */

const MARK = 'data-seed-body-scroll';

const CSS_TEXT = `
  html[${MARK}] {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  html[${MARK}='vertical'] {
    writing-mode: vertical-rl;
  }
  html[${MARK}] > body {
    flex: 0 1 auto;
    min-width: 0;
    min-height: 0;
    overflow: auto;
  }
  /* As wide as it would be unmarked, where the book centres its body. */
  :where(html[${MARK}='rtl'] > body) {
    width: -moz-available;
    width: -webkit-fill-available;
    width: stretch;
  }
`;

/** How a page that starts at its right edge runs, or null for any other. The
 *  body's writing mode and direction are the page's, by CSS Writing Modes. */
function fromTheRight(doc: Document): 'vertical' | 'rtl' | null {
  const style = doc.defaultView?.getComputedStyle(doc.body);
  if (!style) return null;
  if (style.writingMode === 'vertical-rl' || style.writingMode === 'sideways-rl') return 'vertical';
  return style.writingMode === 'horizontal-tb' && style.direction === 'rtl' ? 'rtl' : null;
}

function update(doc: Document): void {
  if (!doc.body || !doc.defaultView) return;
  // Measured without the mark, whose writing mode the body would inherit.
  doc.documentElement.removeAttribute(MARK);
  const runs = fromTheRight(doc);
  if (runs) doc.documentElement.setAttribute(MARK, runs);
}

/** Scroll the body of a page that starts at its right edge, now and whenever a stylesheet that
 *  arrives or is swapped later changes which way the page runs. */
export function scrollBodyFromRight(doc: Document): void {
  const style = doc.createElement('style');
  style.textContent = CSS_TEXT;
  doc.head.appendChild(style);
  update(doc);
  doc.addEventListener(
    'load',
    event => {
      if ((event.target as Element).localName !== 'link') return;
      // A swapped stylesheet's old copy leaves as the new one loads.
      doc.defaultView?.requestAnimationFrame(() => update(doc));
    },
    true
  );
}
