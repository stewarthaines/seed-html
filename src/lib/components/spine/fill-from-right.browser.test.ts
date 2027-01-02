import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import PreviewPane from './PreviewPane.svelte';

/** Safari on iPad mishandles a page in a frame that itself scrolls sideways from
 *  its right edge, so vertical and right-to-left pages must scroll their body.
 *  No engine here has the fault: this holds the layout that avoids it. */

const chapter = (head: string, extra: string) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="ja" xml:lang="ja"><head><title>x</title>
${head}</head>
<body><h1>第一章</h1>${extra}<p>${'これは縦書きの本です。'.repeat(600)}</p></body></html>`;

let view: ReturnType<typeof mount> | undefined;
beforeEach(() => localStorage.setItem('seedhtml_preview_device', 'desktop'));
afterEach(async () => {
  if (view) await unmount(view);
  view = undefined;
  localStorage.clear();
});

async function open(head: string, extra = '') {
  const target = document.createElement('div');
  target.style.cssText = 'width: 700px; height: 600px';
  document.body.append(target);
  view = mount(PreviewPane, {
    target,
    props: { xhtmlContent: chapter(head, extra), chapterId: 'ch1', onNavigate: undefined },
  });
  return vi.waitFor(() => {
    const doc = target.querySelector('iframe')?.contentDocument;
    if (!doc?.querySelector('h1')) throw new Error('not written');
    return doc;
  });
}

const vertical = 'writing-mode: vertical-rl;';
const sheet = URL.createObjectURL(new Blob([`html { ${vertical} }`], { type: 'text/css' }));

describe('the Fill preview of a page that starts at its right edge', () => {
  it.each([
    ['set on the page', `<style>html { ${vertical} }</style>`],
    ['set on the body', `<style>body { ${vertical} }</style>`],
    ['set in a linked stylesheet', `<link rel="stylesheet" href="${sheet}"/>`],
  ])('scrolls its body, from the first column, %s', async (_, head) => {
    const doc = await open(head);
    const { body, documentElement: page } = doc;
    await vi.waitFor(() => expect(body.scrollWidth).toBeGreaterThan(body.clientWidth + 100));

    expect(page.scrollWidth).toBe(page.clientWidth);
    const title = doc.querySelector('h1')!.getBoundingClientRect();
    expect(title.right).toBeLessThanOrEqual(page.clientWidth);
    expect(title.left).toBeGreaterThan(page.clientWidth / 2);

    body.scrollLeft = -100000;
    const text = doc.querySelector('p')!.getBoundingClientRect();
    expect(text.left).toBeGreaterThanOrEqual(0);
  });

  it.each([
    ['', 8],
    ['body { max-width: 300px; margin: 0 auto; }', undefined],
  ])('scrolls the body of a right-to-left page both ways %s', async (css, margin) => {
    const wide = '<div style="width: 2000px; height: 20px">جدول</div>';
    const doc = await open(`<style>html { direction: rtl; } ${css}</style>`, wide);
    const { body, documentElement: page } = doc;
    expect(page.scrollWidth).toBe(page.clientWidth);
    expect(page.scrollHeight).toBe(page.clientHeight);
    expect(body.scrollWidth).toBeGreaterThan(body.clientWidth);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);

    const box = body.getBoundingClientRect();
    const end = page.clientWidth - box.right;
    if (margin !== undefined) expect([box.left, end]).toEqual([margin, margin]);
    else {
      expect(box.width).toBe(300);
      expect(box.left).toBeCloseTo(end, 0);
    }
  });

  it('leaves a left-to-right page to scroll itself', async () => {
    const { body, documentElement: page } = await open('');
    expect(page.scrollHeight).toBeGreaterThan(page.clientHeight);
    expect(body.scrollHeight).toBeLessThanOrEqual(page.scrollHeight);
    expect(getComputedStyle(body).overflow).toBe('visible');
    expect(getComputedStyle(page).display).toBe('block');
  });
});
