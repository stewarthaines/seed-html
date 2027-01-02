import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import PreviewPane from './PreviewPane.svelte';

/** A Japanese chapter in vertical lines: its pages turn to the left. */
const CHAPTER = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" lang="ja" xml:lang="ja"><head><title>x</title>
<style>html { writing-mode: vertical-rl; }</style></head>
<body><p>${'これは縦書きの本です。'.repeat(600)}</p></body></html>`;

const base = document.createElement('base');
let view: ReturnType<typeof mount> | undefined;

beforeAll(() => {
  // The reader engine is found from the document's base, which in the test
  // runner is not the server's root.
  base.href = `${location.origin}/`;
  document.head.prepend(base);
});
afterAll(() => base.remove());
beforeEach(() => localStorage.setItem('seedhtml_preview_device', 'read'));
afterEach(async () => {
  if (view) await unmount(view);
  view = undefined;
  localStorage.clear();
});

async function open(pageDirection: 'ltr' | 'rtl') {
  const target = document.createElement('div');
  target.style.cssText = 'width: 700px; height: 600px';
  document.body.append(target);
  view = mount(PreviewPane, {
    target,
    props: { xhtmlContent: CHAPTER, chapterId: 'ch1', onNavigate: undefined, pageDirection },
  });
  const pager = await vi.waitFor(
    () => {
      const found = document.querySelector('.read-pager');
      if (!found || found.querySelector('select')!.options.length < 3) throw new Error('no pages');
      return found;
    },
    { timeout: 8000 }
  );
  const [left, right] = pager.querySelectorAll('button');
  const page = () => pager.querySelector('select')!.value;
  /** Turn with a button. The engine ignores one while it settles, so ask again
   *  for as long as the page hasn't changed. */
  const turn = async (button: HTMLButtonElement) => {
    const from = page();
    await vi.waitFor(
      () => {
        if (page() !== from) return;
        button.click();
        throw new Error('not turned');
      },
      { timeout: 5000, interval: 300 }
    );
    return page();
  };
  return { left, right, turn };
}

describe('the preview’s page-turn arrows', () => {
  it('in a book that turns right to left, left is the next page', async () => {
    const { left, right, turn } = await open('rtl');
    expect(left.getAttribute('aria-label')).toBe('Next page');
    expect(right.getAttribute('aria-label')).toBe('Previous page');
    expect(await turn(left)).toBe('2');
    expect(await turn(right)).toBe('1');
  });

  it('otherwise right is the next page', async () => {
    const { left, right, turn } = await open('ltr');
    expect(left.getAttribute('aria-label')).toBe('Previous page');
    expect(right.getAttribute('aria-label')).toBe('Next page');
    expect(await turn(right)).toBe('2');
    expect(await turn(left)).toBe('1');
  });
});
