/**
 * Right-to-left and vertical books in the paginated document. Paged.js finds a page's end by
 * text landing to the right of it, so a right-to-left page box never ended and
 * the rest of the chapter was laid out past its left edge. Only real layout
 * shows it. Vertical text turned the page boxes themselves on their side, so its
 * tests measure against the sheet of paper. The print window's own toolbar keeps clear of the book's direction
 * too. Run with `npm run test:storage`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { describePages } from './page-description.js';
import { buildPagedDocument } from './pdf-export.js';
import sesameCss from '../../../extensions/japanese-manuscript/japanese-manuscript.css?raw';

const DONE = 'rtl-pages-done';

interface Paged {
  pages: number;
  /** The numbers, in page order. */
  words: number[];
  /** Numbered words drawn outside their page's content box. */
  outside: string[];
  frame: HTMLIFrameElement;
}

const base = document.createElement('base');

beforeAll(() => {
  // The builder finds Paged.js from the document's base, which in the test
  // runner is not the server's root.
  base.href = `${location.origin}/`;
  document.head.prepend(base);
});

afterAll(() => base.remove());

afterEach(() => document.querySelectorAll('iframe').forEach(frame => frame.remove()));

/**
 * Text with a number every few words, counting from `start`: each must come out
 * once, in order. Mixing numbers in matters: Firefox fails to wrap such a line
 * in a paragraph with a `::first-letter` style (patches/paged.polyfill.md, 6).
 */
function numbered(word: string, start: number, count: number): string {
  const phrase = `${word} `.repeat(5);
  return Array.from({ length: count }, (_, i) => `${phrase}${word}${start + i}`).join(' ');
}

const NUMBERS = 260;

/** Short paragraphs, one longer than a page, a list and a table. */
function chapterBody(word: string): string {
  let next = 10000;
  const take = (count: number): string => {
    const words = numbered(word, next, count);
    next += count;
    return words;
  };
  const many = (count: number, item: () => string): string =>
    Array.from({ length: count }, item).join('');
  return (
    `<main><h1>${word}</h1>` +
    many(5, () => `<p>${take(2)}</p>`) +
    `<p>${take(150)}</p>` +
    `<ol>${many(40, () => `<li>${take(1)}</li>`)}</ol>` +
    `<table>${many(30, () => `<tr><td>${take(1)}</td><td>${take(1)}</td></tr>`)}</table>` +
    `</main>`
  );
}

function section(body: string, attributes = ''): string {
  return `<section class="pdf-chapter"${attributes}>${body}</section>`;
}

/**
 * As the app does on the way to the print window: the document is parsed as
 * XHTML, written out again and read as HTML. A `>` in its <style> comes out as
 * `&gt;`, and the browser drops that rule.
 */
function throughXhtml(source: string): string {
  const parsed = new DOMParser().parseFromString(source, 'application/xhtml+xml');
  const error = parsed.querySelector('parsererror');
  if (error) throw new Error(error.textContent ?? 'not well-formed');
  return new XMLSerializer().serializeToString(parsed);
}

/** Paginate as the app does: written into a frame as HTML, then a message. */
async function layOut(
  sections: string[],
  lang: string,
  bookCss: string
): Promise<HTMLIFrameElement> {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'width: 900px; height: 1200px';
  document.body.append(frame);
  const doc = frame.contentDocument!;
  const done = new Promise<void>(resolve => {
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== frame.contentWindow || event.data !== DONE) return;
      window.removeEventListener('message', onMessage);
      resolve();
    };
    window.addEventListener('message', onMessage);
  });
  doc.open();
  doc.write(
    throughXhtml(
      buildPagedDocument(sections, {
        lang,
        doneMessage: DONE,
        headExtra: bookCss ? `<style>${bookCss}</style>` : '',
      })
    )
  );
  doc.close();
  await done;
  return frame;
}

async function paginate(sections: string[], lang: string, bookCss = ''): Promise<Paged> {
  const frame = await layOut(sections, lang, bookCss);
  const doc = frame.contentDocument!;
  const contents = Array.from(doc.querySelectorAll('.pagedjs_page_content'));
  const words: number[] = [];
  const outside: string[] = [];
  for (const content of contents) {
    const box = content.getBoundingClientRect();
    const walker = doc.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const match of (node.textContent ?? '').matchAll(/\p{L}+(\d{5})/gu)) {
        words.push(Number(match[1]));
        const range = doc.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rect = range.getBoundingClientRect();
        if (
          rect.left < box.left - 1 ||
          rect.right > box.right + 1 ||
          rect.top < box.top - 1 ||
          rect.bottom > box.bottom + 1
        ) {
          outside.push(match[0]);
        }
      }
    }
  }
  return { pages: contents.length, words, outside, frame };
}

function expectWhole(result: Paged, count = NUMBERS): void {
  expect(result.pages).toBeGreaterThan(1);
  expect(result.words).toEqual(Array.from({ length: count }, (_, i) => 10000 + i));
  expect(result.outside).toEqual([]);
}

/** The computed direction of everything a selector matches, without repeats. */
function directions(frame: HTMLIFrameElement, selector: string): string[] {
  const found = Array.from(frame.contentDocument!.querySelectorAll(selector));
  return [...new Set(found.map(el => frame.contentWindow!.getComputedStyle(el).direction))];
}

describe('the print window’s toolbar', () => {
  it.each([
    ['vertical', 'ja', 'html { writing-mode: vertical-rl; }'],
    ['right-to-left', 'ar', ''],
  ])('stays one row across the top in a %s book', async (_name, lang, bookCss) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'width: 900px; height: 700px';
    document.body.append(frame);
    const doc = frame.contentDocument!;
    doc.open();
    doc.write(
      throughXhtml(
        buildPagedDocument([section('<main><p>x</p></main>')], {
          lang,
          afterMode: 'print-button',
          headExtra: `<style>${bookCss}</style>`,
        })
      )
    );
    doc.close();
    const bar = await vi.waitFor(
      () => {
        const found = doc.querySelector('.pdf-export-bar');
        if (!found) throw new Error('no toolbar yet');
        return found;
      },
      { timeout: 8000 }
    );
    expect(bar.getBoundingClientRect().height).toBeLessThan(80);
    const [save, close] = Array.from(bar.querySelectorAll('button'), button =>
      button.getBoundingClientRect()
    );
    expect(save.width).toBeGreaterThan(save.height);
    // Save at the start of the row, Close at its far end.
    expect(save.left).toBeLessThan(40);
    expect(close.right).toBeGreaterThan(bar.getBoundingClientRect().right - 40);
  });
});

describe('pages of a right-to-left book', () => {
  it.each([
    ['Arabic', 'ar', 'كلمة', 'rtl'],
    ['Hebrew', 'he', 'מילה', 'rtl'],
    ['English', 'en', 'word', 'ltr'],
  ])('%s keeps every word, in order and on its page', async (_name, lang, word, dir) => {
    const result = await paginate(
      [section(chapterBody(word), ` lang="${lang}"${dir === 'rtl' ? ' dir="rtl"' : ''}`)],
      lang
    );
    expectWhole(result);
    expect(directions(result.frame, '.pagedjs_page_content p')).toEqual([dir]);
  });

  it('keeps the direction of a chapter that names no language', async () => {
    const result = await paginate([section(chapterBody('كلمة'))], 'ar');
    expectWhole(result);
    expect(directions(result.frame, '.pagedjs_page_content p')).toEqual(['rtl']);
  });

  it('keeps the direction of footnotes', async () => {
    const note = '<p>كلمة<span class="note">حاشية</span></p>';
    const result = await paginate(
      [section(`${note}${chapterBody('كلمة')}`, ' lang="ar" dir="rtl"')],
      'ar',
      '.note { float: footnote; }'
    );
    expectWhole(result);
    expect(directions(result.frame, '.pagedjs_footnote_inner_content .note')).toEqual(['rtl']);
  });

  it('holds when a book sets the direction of every box', async () => {
    const result = await paginate(
      [section(chapterBody('كلمة'), ' lang="ar" dir="rtl"')],
      'ar',
      '[dir="rtl"] div { direction: rtl; }'
    );
    expectWhole(result);
  });
});

/** What is wrong with the pages of a vertical book, measured against the paper. */
interface Sheets {
  pages: number;
  numbers: number[];
  /** Pages whose text area isn't upright and on the paper. */
  sideways: number[];
  /** Pages with text drawn off the paper. */
  offPaper: number[];
  images: { left: number; top: number; width: number; height: number }[];
  frame: HTMLIFrameElement;
}

function within(rect: DOMRect, box: DOMRect): boolean {
  return (
    rect.left >= box.left - 1 &&
    rect.right <= box.right + 1 &&
    rect.top >= box.top - 1 &&
    rect.bottom <= box.bottom + 1
  );
}

async function verticalSheets(body: string, bookCss: string, cover = ''): Promise<Sheets> {
  const frame = await layOut(
    [...(cover ? [cover] : []), section(body, ' lang="ja"')],
    'ja',
    bookCss
  );
  const doc = frame.contentDocument!;
  const result: Omit<Sheets, 'numbers'> = {
    pages: 0,
    sideways: [],
    offPaper: [],
    images: [],
    frame,
  };
  let text = '';
  doc.querySelectorAll('.pagedjs_page').forEach((page, index) => {
    result.pages++;
    const paper = page.getBoundingClientRect();
    const content = page.querySelector('.pagedjs_page_content')!;
    const box = content.getBoundingClientRect();
    if (box.width >= box.height || !within(box, paper)) result.sideways.push(index + 1);
    const walker = doc.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    const range = doc.createRange();
    let off = false;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      text += node.textContent;
      range.selectNodeContents(node);
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width > 0 && rect.height > 0 && !within(rect, paper)) off = true;
      }
    }
    if (off) result.offPaper.push(index + 1);
    content.querySelectorAll('img').forEach(img => {
      const { left, top, width, height } = img.getBoundingClientRect();
      result.images.push({ left: left - paper.left, top: top - paper.top, width, height });
      if (!within(img.getBoundingClientRect(), paper)) result.offPaper.push(index + 1);
    });
  });
  // A number may run on to the next page, with the hyphen Paged.js puts there.
  const numbers = Array.from(text.replace(/\u2011/g, '').matchAll(/1\d{4}/g), m => Number(m[0]));
  return { ...result, numbers };
}

function expectUpright(result: Sheets, count: number): void {
  expect(result.pages).toBeGreaterThan(1);
  expect(result.sideways).toEqual([]);
  expect(result.offPaper).toEqual([]);
  expect(result.numbers).toEqual(Array.from({ length: count }, (_, i) => 10000 + i));
}

/** Sentences, each ending in the next number from 10000. */
function sentences(): { take: (count: number) => string; total: () => number } {
  let next = 10000;
  return {
    take: count =>
      Array.from(
        { length: count },
        () => `これは縦書きの見本で、行は右から左へ進みます。${next++}`
      ).join(''),
    total: () => next - 10000,
  };
}

const many = (count: number, item: () => string): string =>
  Array.from({ length: count }, item).join('');

const picture = (width: number, height: number): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%"/></svg>`
  )}`;

describe('pages of a vertical book', () => {
  it.each([
    ['html', 'vertical-rl'],
    ['body', 'vertical-rl'],
    ['html', 'vertical-lr'],
  ])('set on %s as %s, keep their text on the paper, in order', async (element, mode) => {
    const { take, total } = sentences();
    const body =
      `<main><h1>見本</h1>${many(6, () => `<p>${take(3)}</p>`)}<p>${take(90)}</p>` +
      `<ol>${many(20, () => `<li>${take(1)}</li>`)}</ol></main>`;
    const result = await verticalSheets(body, `${element} { writing-mode: ${mode}; }`);
    expectUpright(result, total());
    const paragraph = result.frame.contentDocument!.querySelector('.pagedjs_page_content p')!;
    expect(result.frame.contentWindow!.getComputedStyle(paragraph).writingMode).toBe(mode);
  });

  it('holds when a book sets the writing mode of every box', async () => {
    const { take, total } = sentences();
    const result = await verticalSheets(
      `<main>${many(30, () => `<p>${take(3)}</p>`)}</main>`,
      'html, body, div, section, main { writing-mode: vertical-rl; }'
    );
    expectUpright(result, total());
  });

  it('fit their pictures, and keep a small one its own size', async () => {
    const { take, total } = sentences();
    const body =
      `<main><p>${take(3)}<img class="glyph" src="${picture(400, 400)}" alt="" /></p>` +
      `<p><img src="${picture(1600, 400)}" alt="" /></p><p>${take(20)}</p>` +
      `<p><img src="${picture(400, 1600)}" alt="" /></p><p>${take(20)}</p></main>`;
    const result = await verticalSheets(
      body,
      'html { writing-mode: vertical-rl; } .glyph { width: 16px; }'
    );
    expectUpright(result, total());
    const [glyph, wide, tall] = result.images;
    expect([glyph.width, glyph.height]).toEqual([16, 16]);
    expect(wide.width / wide.height).toBeCloseTo(4, 0);
    expect(tall.height / tall.width).toBeCloseTo(4, 0);
  });

  it('fill the cover page with the cover', async () => {
    const { take, total } = sentences();
    const result = await verticalSheets(
      `<main>${many(20, () => `<p>${take(3)}</p>`)}</main>`,
      'html { writing-mode: vertical-rl; }',
      `<section class="pdf-cover"><img src="${picture(1600, 2400)}" alt="" /></section>`
    );
    expectUpright(result, total());
    const paper = result.frame.contentDocument!.querySelector('.pagedjs_page')!;
    const { width, height } = paper.getBoundingClientRect();
    const [cover] = result.images;
    expect(Math.abs(cover.left) + Math.abs(cover.top)).toBeLessThan(2);
    expect(Math.abs(cover.width - width) + Math.abs(cover.height - height)).toBeLessThan(3);
  });

  it('are named as left out of the accessible PDF', async () => {
    const frame = await layOut(
      [section('<main><p>これは見本です。</p></main>', ' lang="ja"')],
      'ja',
      'html { writing-mode: vertical-rl; }'
    );
    const { problems } = describePages(frame.contentDocument!, { title: '見本' });
    expect(problems).toContain('writing-mode: vertical-rl');
  });

  it('have their emphasis dots named as left out too', async () => {
    const frame = await layOut(
      [section('<p>山へ<em class="sesame">柴刈り</em>に</p>', ' lang="ja"')],
      'ja',
      sesameCss
    );
    const { problems } = describePages(frame.contentDocument!, { title: '見本' });
    expect(problems).toContain('text-emphasis');
  });

  // Firefox doesn't divide a vertical table between pages.
  it.skipIf(navigator.userAgent.includes('Firefox'))('divide a long table', async () => {
    const { take, total } = sentences();
    const rows = many(30, () => `<tr><td>${take(1)}</td><td>${take(1)}</td></tr>`);
    const result = await verticalSheets(
      `<main><table>${rows}</table><p>${take(3)}</p></main>`,
      'html { writing-mode: vertical-rl; }'
    );
    expectUpright(result, total());
  });
});
