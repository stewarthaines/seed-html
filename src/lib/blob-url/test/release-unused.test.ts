/**
 * What the registry holds from one document to the next: the files the current
 * one uses, however many were shown before it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlobURLManager } from '../blob-url-manager.js';

const page = (body: string, head = '') =>
  `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title>${head}</head><body>${body}</body></html>`;
const images = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => `<img src="../Images/i${from + i}.png" alt="" />`).join(
    ''
  );
const shown = (xhtml: string) => xhtml.match(/src="blob:/g)?.length ?? 0;

describe('blob URLs from one document to the next', () => {
  let live: Set<string>;
  let manager: BlobURLManager;
  let getFile: ReturnType<typeof vi.fn>;

  function make(maxBlobURLs: number): BlobURLManager {
    const made = new BlobURLManager({
      maxBlobURLs,
      basePath: 'OEBPS',
      fileStorage: {
        supportsDirectBlobURLs: () => true,
        getFile,
        getFileInfo: async () => ({ lastModified: new Date(5), size: 1 }),
        readTextFile: async () => `@font-face { src: url('../Fonts/f.woff2') }`,
      } as any,
    });
    made.setActiveWorkspace('ws');
    return made;
  }

  beforeEach(() => {
    live = new Set();
    let n = 0;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:test/${n++}`;
      live.add(url);
      return url;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(url => void live.delete(url));
    getFile = vi.fn(async () => new File(['x'], 'x', { lastModified: 5 }));
    manager = make(40);
  });

  afterEach(() => vi.restoreAllMocks());

  it('shows every image of every chapter, past the limit in total', async () => {
    for (let chapter = 0; chapter < 5; chapter++) {
      const xhtml = await manager.processXHTMLForPreview(page(images(chapter * 30, 30)));
      expect(shown(xhtml)).toBe(30);
      expect(live.size).toBe(30);
    }
    expect(shown(await manager.processXHTMLForPreview(page(images(0, 30))))).toBe(30);
  });

  it('keeps what the next chapter shares, and the files its stylesheet names', async () => {
    const css = '<link href="../Styles/page.css" />';
    await manager.processXHTMLForPreview(page(images(0, 2), css));
    const font = await manager.createBlobURL('Fonts/f.woff2');
    const sheet = await manager.createBlobURL('Styles/page.css');

    const next = await manager.processXHTMLForPreview(page(images(1, 2), css));

    expect(next).toContain(sheet);
    expect(live).toContain(font);
    expect(live.size).toBe(4); // the sheet, its font, i1 and i2
    expect(getFile.mock.calls.filter(call => call[1] === 'OEBPS/Images/i1.png')).toHaveLength(1);
  });

  it('renders a chapter that exactly fills the limit a second time', async () => {
    await manager.processXHTMLForPreview(page(images(0, 40)));
    expect(shown(await manager.processXHTMLForPreview(page(images(0, 40))))).toBe(40);
  });

  it('marks only the images beyond the limit in one chapter', async () => {
    const xhtml = await manager.processXHTMLForPreview(page(images(0, 50)));
    expect(shown(xhtml)).toBe(40);
    expect(xhtml.match(/data-seed-missing/g)).toHaveLength(10);
  });

  it('keeps both of two documents processed at once until both are done', async () => {
    const both = await Promise.all([
      manager.processXHTMLForPreview(page(images(0, 3))),
      manager.processXHTMLForPreview(page(images(10, 12))),
    ]);
    for (const xhtml of both) {
      for (const [, url] of xhtml.matchAll(/src="(blob:[^"]+)"/g)) expect(live).toContain(url);
    }
  });
});
