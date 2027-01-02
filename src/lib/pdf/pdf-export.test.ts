import { OPEN_RULES } from '../preview/script-policy.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { coverImageHref, buildPagedDocument } from './pdf-export.js';
import { generateXHTMLDocument } from '../transform/xhtml-template.js';
import type { ManifestItem } from '../epub/opf-utils.js';
import type { PrintSettings } from '../services/settings/settings.service.js';

const onPrint: PrintSettings = {
  page_size: 'A4',
  margin: 'normal',
  page_numbers: true,
  cover_page: true,
};
const offPrint: PrintSettings = { ...onPrint, cover_page: false };

const item = (over: Partial<ManifestItem>): ManifestItem => ({
  id: over.href ?? 'id',
  href: 'x',
  mediaType: 'application/octet-stream',
  ...over,
});

describe('coverImageHref', () => {
  const coverPng = item({
    href: 'Images/cover.png',
    mediaType: 'image/png',
    properties: ['cover-image'],
  });

  it('returns null when cover_page is off', () => {
    expect(coverImageHref([coverPng], offPrint)).toBeNull();
  });

  it('returns null when there is no cover-image item', () => {
    const manifest = [item({ href: 'Text/ch1.xhtml', mediaType: 'application/xhtml+xml' })];
    expect(coverImageHref(manifest, onPrint)).toBeNull();
  });

  it('prefers the SVG sibling of the cover-image item (generated cover)', () => {
    const manifest = [item({ href: 'Images/cover.svg', mediaType: 'image/svg+xml' }), coverPng];
    expect(coverImageHref(manifest, onPrint)).toBe('Images/cover.svg');
  });

  it('falls back to the cover-image item when there is no SVG sibling (imported raster)', () => {
    const manifest = [
      item({ href: 'images/mycover.jpg', mediaType: 'image/jpeg', properties: ['cover-image'] }),
    ];
    expect(coverImageHref(manifest, onPrint)).toBe('images/mycover.jpg');
  });

  it('defaults to on when print settings are undefined', () => {
    expect(coverImageHref([coverPng], undefined)).toBe('Images/cover.png');
  });
});

describe('buildPagedDocument @page rule', () => {
  const sections = ['<section class="pdf-chapter">x</section>'];

  it('uses the presets when no custom values are set', () => {
    const html = buildPagedDocument(sections, { print: onPrint });
    expect(html).toContain('size: A4;');
    expect(html).toContain('margin: 18mm;');
  });

  it('passes custom size and margin strings through verbatim', () => {
    const html = buildPagedDocument(sections, {
      print: { ...onPrint, custom_size: '140mm 216mm', custom_margin: '20mm 15mm 25mm 15mm' },
    });
    expect(html).toContain('size: 140mm 216mm;');
    expect(html).toContain('margin: 20mm 15mm 25mm 15mm;');
  });

  it('falls back to the presets when custom values are blank', () => {
    const html = buildPagedDocument(sections, {
      print: { ...onPrint, custom_size: '  ', custom_margin: '' },
    });
    expect(html).toContain('size: A4;');
    expect(html).toContain('margin: 18mm;');
  });
});

describe('buildPagedDocument text direction', () => {
  it('sets dir="rtl" on <html> for a right-to-left book language', () => {
    const html = buildPagedDocument(['<section class="pdf-chapter">x</section>'], { lang: 'ar' });
    expect(html).toContain('lang="ar" xml:lang="ar" dir="rtl">');
  });

  it('omits dir for a left-to-right book language', () => {
    const html = buildPagedDocument(['<section class="pdf-chapter">x</section>'], { lang: 'en' });
    expect(html).not.toContain('dir="rtl"');
  });
});

describe('vertical text on its way to a PDF', () => {
  const chapter = (vertical: boolean) =>
    generateXHTMLDocument('<p>x</p>', {
      title: 'x',
      language: 'ja',
      stylesheets: ['Styles/book.css'],
      scripts: [],
      vertical,
    });

  it('is taken from the chapter’s head, and goes ahead of the book’s stylesheets', () => {
    const { section, hrefs, vertical } = chapterToSection(chapter(true))!;
    expect(vertical).toBe(true);
    const html = buildPagedDocument([section], { stylesheetHrefs: hrefs, vertical });
    const style = html.indexOf('<style data-seed-writing-mode');
    expect(style).toBeGreaterThan(-1);
    expect(style).toBeLessThan(html.indexOf('book.css'));
  });

  it('is absent from other books', () => {
    const { section, vertical } = chapterToSection(chapter(false))!;
    expect(vertical).toBe(false);
    expect(buildPagedDocument([section], { vertical })).not.toContain('data-seed-writing-mode');
  });
});

describe('buildPagedDocument preview bridge', () => {
  const section = '<section class="pdf-chapter">x</section>';

  it('installs window.seed and fires the paginated hook only when previewBridge is set', () => {
    const withBridge = buildPagedDocument([section], { previewBridge: { idref: 'chap-03' } });
    expect(withBridge).toContain('window.seed=');
    expect(withBridge).toContain("type:'seed-save-data'");
    // The realm is stamped with its idref at injection time and every
    // saveData message echoes it (the handler drops mismatched echoes).
    expect(withBridge).toContain('var idref="chap-03"');
    expect(withBridge).toContain('idref:idref');
    expect(withBridge).toContain('window.seed.hooks');
    expect(withBridge).toContain('.paginated({idref:"chap-03",document:document})');

    const noBridge = buildPagedDocument([section], {});
    expect(noBridge).not.toContain('window.seed=');
    expect(noBridge).not.toContain('.paginated(');
  });

  it('defines the bridge before the injected head fragment so head.xml can use it', () => {
    const html = buildPagedDocument([section], {
      previewBridge: { idref: 'c1' },
      headExtra: '<script data-head-xml="1"></script>',
    });
    expect(html.indexOf('window.seed=')).toBeLessThan(html.indexOf('data-head-xml'));
  });

  it('escapes the idref for the XHTML-reparsed export document', () => {
    const html = buildPagedDocument([section], { previewBridge: { idref: 'a<b&c' } });
    expect(html).not.toContain('idref:"a<b&c"');
    expect(html).toContain('\\u003c'); // < escaped inside the JS string literal
  });
});

// ---------------------------------------------------------------------------
// Coverage-review regressions: XHTML-safe embedding, running-header title
// selection, blob-URL ownership on a failed window hand-off, and skipped-
// chapter reporting.
// ---------------------------------------------------------------------------

// Hostile-locale stand-in: every label comes back carrying the two characters
// (& and <) that bare JSON.stringify leaves raw inside the inline script.
vi.mock('../i18n/index.js', async () => ({
  documentDirection: (await import('svelte/store')).readable('ltr'),
  translate: (msgid: string) => `${msgid} & <hostile>`,
}));

// Capture BlobURLManager instances so ownership/cleanup can be asserted.
const blobInstances: Array<{
  processXHTMLForPreview: any;
  cleanup: any;
  setActiveWorkspace: any;
  setHoldDocuments: any;
}> = [];
vi.mock('../blob-url/blob-url-manager.js', () => ({
  BlobURLManager: vi.fn(function (this: any) {
    this.setActiveWorkspace = vi.fn();
    this.setHoldDocuments = vi.fn();
    this.processXHTMLForPreview = vi.fn(async (master: string) => master);
    this.cleanup = vi.fn();
    blobInstances.push(this);
  }),
}));

vi.mock('../book-server/book-server.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../book-server/book-server.js')>()),
  isBookServingAvailable: vi.fn(() => false),
}));

import { BOOK_FRAME_PATH, isBookServingAvailable } from '../book-server/book-server.js';
import { chapterToSection, exportPdf } from './pdf-export.js';

const CH_XHTML = (body: string, head = '') =>
  `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head>${head}</head><body>${body}</body></html>`;

describe('buildPagedDocument XHTML safety', () => {
  it('escapes stylesheet hrefs (getAttribute returns the decoded value)', () => {
    const html = buildPagedDocument(['<section>x</section>'], {
      stylesheetHrefs: ['Styles/a&b.css'],
    });

    expect(html).toContain('href="Styles/a&amp;b.css"');
    expect(html).not.toContain('href="Styles/a&b.css"');
  });

  it('survives an XHTML re-parse with translated toolbar labels containing & and <', () => {
    const html = buildPagedDocument(['<section class="pdf-chapter">x</section>'], {
      afterMode: 'print-button',
    });

    const doc = new DOMParser().parseFromString(html, 'application/xhtml+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    // The hostile characters are embedded as \uXXXX escapes, never raw.
    expect(html).toContain('\\u0026 \\u003chostile\\u003e');
  });
});

describe('chapterToSection running-header title', () => {
  it('uses the head <title>, not an inline SVG accessibility <title>', () => {
    const xhtml = CH_XHTML(
      '<svg><title>decorative fleuron</title><rect/></svg><p>text</p>',
      '<title>Chapter One</title>'
    );

    const result = chapterToSection(xhtml, 'ch1');

    expect(result?.section).toContain('>Chapter One</span>');
    expect(result?.section).not.toContain('>decorative fleuron</span>');
  });

  it('falls back to the first heading when the only <title> is an SVG one', () => {
    const xhtml = CH_XHTML('<svg><title>decorative</title></svg><h1>Real Heading</h1>');

    const result = chapterToSection(xhtml, 'ch1');

    expect(result?.section).toContain('>Real Heading</span>');
  });

  it('shows the heading as the contents do, without the readings beside words', () => {
    const xhtml = CH_XHTML('<h1>1<br/><ruby>紅蓮<rt>ヘルフレイム</rt></ruby></h1>');

    expect(chapterToSection(xhtml, 'ch1')?.section).toContain('>1: 紅蓮</span>');
  });
});

describe('exportPdf', () => {
  const workspace = {
    id: 'ws-1',
    pathInfo: { basePath: 'OEBPS' },
    opf: { metadata: {}, manifest: [], spine: [] },
  } as any;

  function makeWin(overrides: Partial<Record<'open' | 'write' | 'close', () => void>> = {}) {
    return {
      closed: false,
      close: vi.fn(),
      document: {
        open: vi.fn(overrides.open),
        write: vi.fn(overrides.write),
        close: vi.fn(overrides.close),
      },
    } as unknown as Window;
  }

  const chapter = (id: string, xhtmlContent: string) => ({ id, xhtmlContent });
  const service = (chapters: Array<{ id: string; xhtmlContent: string }>) =>
    ({ loadAllLinearChapterContents: vi.fn(async () => chapters) }) as any;

  beforeEach(() => {
    blobInstances.length = 0;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rewrites cross-chapter links to internal fragments for the combined document', async () => {
    const win = makeWin();
    vi.spyOn(window, 'open').mockReturnValue(win);

    await exportPdf(
      workspace,
      {} as any,
      service([
        chapter(
          'toc',
          CH_XHTML(
            '<a href="other.xhtml#sec-unique">deep</a>' +
              '<a href="other.xhtml">chapter</a>' +
              '<a href="https://example.com/other.xhtml">external</a>'
          )
        ),
        chapter('other', CH_XHTML('<section id="sec-unique"><p>target</p></section>')),
      ]),
      OPEN_RULES
    );

    const written = (win.document.write as any).mock.calls.at(-1)[0] as string;
    // Unique fragment → direct target; bare file link → the chapter's anchor.
    expect(written).toContain('href="#sec-unique"');
    expect(written).toContain('href="#pdf-chapter-other"');
    expect(written).toContain('id="pdf-chapter-other"');
    // External links pass through untouched.
    expect(written).toContain('href="https://example.com/other.xhtml"');
    expect(written).not.toContain('href="other.xhtml');
  });

  it('falls back to the chapter anchor when the fragment id repeats across chapters', async () => {
    const win = makeWin();
    vi.spyOn(window, 'open').mockReturnValue(win);

    await exportPdf(
      workspace,
      {} as any,
      service([
        chapter('toc', CH_XHTML('<a href="b.xhtml#Intro">to b</a>')),
        chapter('a', CH_XHTML('<section id="Intro"><a href="#Intro">self</a></section>')),
        chapter('b', CH_XHTML('<section id="Intro"><p>x</p></section>')),
      ]),
      OPEN_RULES
    );

    const written = (win.document.write as any).mock.calls.at(-1)[0] as string;
    // The cross-file link lands on chapter b, not the first #Intro in the book…
    expect(written).toContain('href="#pdf-chapter-b"');
    // …and chapter a's own-page link is retargeted to its own chapter anchor.
    expect(written).toContain('href="#pdf-chapter-a"');
    expect(written).not.toContain('href="#Intro"');
  });

  it('reports unparseable chapters instead of silently omitting them', async () => {
    const win = makeWin();
    vi.spyOn(window, 'open').mockReturnValue(win);

    const result = await exportPdf(
      workspace,
      {} as any,
      service([
        chapter('good', CH_XHTML('<p>fine</p>')),
        chapter('broken', '<html><body><p>unclosed'),
      ]),
      OPEN_RULES
    );

    expect(result.skippedChapterIds).toEqual(['broken']);
    expect(win.document.write).toHaveBeenCalled();
  });

  it('frees blob URLs when the hand-off to the print window fails', async () => {
    const win = makeWin({
      open: () => {
        throw new Error('window gone');
      },
    });
    vi.spyOn(window, 'open').mockReturnValue(win);

    await expect(
      exportPdf(workspace, {} as any, service([chapter('ch1', CH_XHTML('<p>x</p>'))]), OPEN_RULES)
    ).rejects.toThrow('window gone');

    expect(blobInstances).toHaveLength(1);
    expect(blobInstances[0].cleanup).toHaveBeenCalledTimes(1);
  });

  it('keeps blob URLs alive until the print window closes, then revokes them', async () => {
    const win = makeWin();
    vi.spyOn(window, 'open').mockReturnValue(win);

    await exportPdf(
      workspace,
      {} as any,
      service([chapter('ch1', CH_XHTML('<p>x</p>'))]),
      OPEN_RULES
    );

    expect(blobInstances).toHaveLength(1);
    expect(blobInstances[0].cleanup).not.toHaveBeenCalled();

    (win as any).closed = true;
    await vi.advanceTimersByTimeAsync(1100);
    expect(blobInstances[0].cleanup).toHaveBeenCalledTimes(1);
  });

  describe('with the service worker in control', () => {
    beforeEach(() => void vi.mocked(isBookServingAvailable).mockReturnValue(true));
    afterEach(() => void vi.mocked(isBookServingAvailable).mockReturnValue(false));

    function startExport() {
      const win = Object.assign(makeWin(), { addEventListener: vi.fn() });
      const go = (URL: string, readyState = 'complete') =>
        Object.assign(win.document, { URL, readyState });
      go('about:blank');
      const open = vi.spyOn(window, 'open').mockReturnValue(win);
      const done = exportPdf(
        workspace,
        {} as any,
        service([chapter('ch1', CH_XHTML('<p>x</p>'))]),
        OPEN_RULES
      );
      return { win, go, open, done };
    }

    it("opens on the worker's page and writes nothing until it arrives", async () => {
      const { win, go, open, done } = startExport();
      const url = String(open.mock.calls[0][0]);
      expect(new URL(url).pathname).toBe(BOOK_FRAME_PATH);

      await vi.advanceTimersByTimeAsync(200);
      go(url, 'loading');
      await vi.advanceTimersByTimeAsync(200);
      expect(win.document.write).not.toHaveBeenCalled();

      go(url);
      await vi.advanceTimersByTimeAsync(50);
      await done;
      expect(vi.mocked(win.document.write).mock.calls.at(-1)?.[0]).toContain('pdf-chapter-ch1');
    });

    it('stops waiting if the window is closed first', async () => {
      const { win, done } = startExport();
      (win as any).closed = true;
      await vi.advanceTimersByTimeAsync(50);
      await expect(done).resolves.toBeDefined();
    });
  });
});
