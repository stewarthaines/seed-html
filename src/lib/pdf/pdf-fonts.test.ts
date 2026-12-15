import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { PDF_FONT_FACES, PDF_FONTS_DIR, pdfFontCss } from './pdf-fonts.js';
import { buildPagedDocument } from './pdf-export.js';

// process/PDF_DEFAULT_FONTS.md
describe('PDF default fonts', () => {
  const css = pdfFontCss('https://example.test/app/SEED.html');

  it('declares every face at an absolute URL beside the app document', () => {
    for (const face of PDF_FONT_FACES) {
      expect(css).toContain(`url('https://example.test/app/${PDF_FONTS_DIR}${face.file}')`);
    }
    expect(css.match(/@font-face/g)).toHaveLength(PDF_FONT_FACES.length);
  });

  it('sets the serif on html and the mono on code, and nothing on headings', () => {
    expect(css).toMatch(/html \{\s*font-family: 'Noto Serif', serif;/);
    expect(css).toMatch(
      /code,\s*kbd,\s*pre,\s*samp \{\s*font-family: 'Noto Sans Mono', monospace;/
    );
    expect(css).not.toMatch(/\bh[1-6]\b/);
    expect(css).not.toMatch(/\bbody\b/);
  });

  it('ships every face it declares, as TrueType', () => {
    for (const face of PDF_FONT_FACES) {
      const path = `public/${PDF_FONTS_DIR}${face.file}`;
      expect(existsSync(path), path).toBe(true);
      // sfnt version 0x00010000: TrueType outlines, which PDFKit can subset.
      expect(readFileSync(path).readUInt32BE(0)).toBe(0x00010000);
    }
  });

  it('is precached by the service worker, so printing works offline', () => {
    const sw = readFileSync('src/pwa/sw-template.js', 'utf8');
    for (const face of PDF_FONT_FACES) {
      expect(sw).toContain(`'/${PDF_FONTS_DIR}${face.file}'`);
    }
  });

  it('goes before the book stylesheets in the print document', () => {
    const html = buildPagedDocument(['<section class="pdf-chapter">x</section>'], {
      stylesheetHrefs: ['blob:book/page.css'],
    });
    const layer = html.indexOf("font-family: 'Noto Serif'");
    expect(layer).toBeGreaterThan(-1);
    expect(layer).toBeLessThan(html.indexOf('blob:book/page.css'));
  });

  it('sets page numbers in the sans, not a system font', () => {
    const html = buildPagedDocument(['<section class="pdf-chapter">x</section>'], {
      print: { page_numbers: true, running_header: true } as never,
    });
    expect(html).not.toContain('system-ui');
    expect(html.match(/font-family: 'Noto Sans', sans-serif;/g)).toHaveLength(2);
  });
});
