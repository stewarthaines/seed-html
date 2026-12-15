/**
 * The PDF's default fonts (process/PDF_DEFAULT_FONTS.md).
 *
 * Every PDF path (the print preview, Save as PDF and the accessible PDF) lays a
 * book out in one print document (`buildPagedDocument`), and this layer goes
 * first in it, before the book's stylesheets. A book that names its own print
 * fonts overrides it; one that names none (the starter page.css keeps its fonts
 * for screen) is set in Noto, which the app serves from `public/pdf-fonts/`.
 * The accessible PDF matches these `@font-face` rules like any book font and
 * embeds subsets of the files. The EPUB itself carries none of them.
 */

/** Where the files are served, relative to the app document. */
export const PDF_FONTS_DIR = 'pdf-fonts/';

/** Family names the layer declares, for the book's CSS to name too. */
export const PDF_FONT_FAMILIES = {
  serif: 'Noto Serif',
  sans: 'Noto Sans',
  mono: 'Noto Sans Mono',
} as const;

interface PdfFontFace {
  family: string;
  weight: 400 | 700;
  style: 'normal' | 'italic';
  file: string;
}

/** Every face the layer declares, and its file in `public/pdf-fonts/`. */
export const PDF_FONT_FACES: readonly PdfFontFace[] = [
  { family: 'Noto Serif', weight: 400, style: 'normal', file: 'NotoSerif-Regular.ttf' },
  { family: 'Noto Serif', weight: 700, style: 'normal', file: 'NotoSerif-Bold.ttf' },
  { family: 'Noto Serif', weight: 400, style: 'italic', file: 'NotoSerif-Italic.ttf' },
  { family: 'Noto Serif', weight: 700, style: 'italic', file: 'NotoSerif-BoldItalic.ttf' },
  { family: 'Noto Sans', weight: 400, style: 'normal', file: 'NotoSans-Regular.ttf' },
  { family: 'Noto Sans', weight: 700, style: 'normal', file: 'NotoSans-Bold.ttf' },
  { family: 'Noto Sans', weight: 400, style: 'italic', file: 'NotoSans-Italic.ttf' },
  { family: 'Noto Sans', weight: 700, style: 'italic', file: 'NotoSans-BoldItalic.ttf' },
  { family: 'Noto Sans Mono', weight: 400, style: 'normal', file: 'NotoSansMono-Regular.ttf' },
  { family: 'Noto Sans Mono', weight: 700, style: 'normal', file: 'NotoSansMono-Bold.ttf' },
];

/**
 * The layer's CSS: a face for each file, at an absolute URL against `baseURI`
 * (the print document is written into a frame whose own base is not the
 * app's), the serif on `html`, and the mono where the browser would otherwise
 * use its own monospace. Nothing on headings or other elements, so a book that
 * sets its font only on `body` keeps it everywhere by inheritance. Page numbers
 * and running heads name the sans in `printPageCss`.
 */
export function pdfFontCss(baseURI: string): string {
  const faces = PDF_FONT_FACES.map(face => {
    const url = new URL(PDF_FONTS_DIR + face.file, baseURI).href;
    return `@font-face {
  font-family: '${face.family}';
  src: url('${url}') format('truetype');
  font-weight: ${face.weight};
  font-style: ${face.style};
}`;
  }).join('\n');
  return `${faces}
html {
  font-family: '${PDF_FONT_FAMILIES.serif}', serif;
}
code,
kbd,
pre,
samp {
  font-family: '${PDF_FONT_FAMILIES.mono}', monospace;
}`;
}
