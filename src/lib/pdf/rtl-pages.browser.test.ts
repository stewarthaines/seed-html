/**
 * Right-to-left books in the paginated document. Paged.js finds a page's end by
 * text landing to the right of it, so a right-to-left page box never ended and
 * the rest of the chapter was laid out past its left edge. Only real layout
 * shows it. The print window's own toolbar keeps clear of the book's direction
 * too. Run with `npm run test:storage`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildPagedDocument } from './pdf-export.js';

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

/** Paginate as the app does: written into a frame as HTML, then a message. */
async function paginate(sections: string[], lang: string, bookCss = ''): Promise<Paged> {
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
    buildPagedDocument(sections, {
      lang,
      doneMessage: DONE,
      headExtra: bookCss ? `<style>${bookCss}</style>` : '',
    })
  );
  doc.close();
  await done;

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
      buildPagedDocument([section('<main><p>x</p></main>')], {
        lang,
        afterMode: 'print-button',
        headExtra: `<style>${bookCss}</style>`,
      })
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
