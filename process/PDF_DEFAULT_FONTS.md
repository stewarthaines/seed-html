# Default fonts for PDFs

Status: built 2026-12-16 on branch `pdf-default-fonts` (uncommitted): Noto Serif for text and headings, Noto Sans for page numbers and running heads, Noto Sans Mono for code. A new book's accessible PDF in Chrome listed nothing and embedded exactly those six faces.

## Problem

The accessible PDF embeds only fonts the book supplies with `@font-face` (process/ACCESSIBLE_PDF_PDFKIT.md: a web page can't read system font files, and there is no system-font fallback). A book that names only system or generic fonts is laid out in whatever the computer has and can't be exported: every font is listed as having no file. That is every book SEED.html creates, because the starter `page.css` it writes into each new book (`src/assets/universal/page.css`) names a system serif stack for `body`, `sans-serif` for headings and `monospace` for `pre` and `code`. Even a book that does carry fonts fails on its page numbers and running heads, which the app's own print CSS sets in `system-ui, sans-serif` (`printPageCss` in `src/lib/pdf/pdf-export.ts`). The aim is a book that exports out of the box.

## Decision (2026-12-15)

The fonts belong to the PDF output, not to the book. An EPUB is the single source, and on screen the fonts are the reader's call, so the EPUB names no fonts and carries none for print's sake; a PDF needs fixed, embedded fonts. Installing fonts into the book through an extension would put a megabyte or two that no reader sees into every EPUB, and tie the PDF's look to the package.

So the app supplies a default font layer in the print document, and it applies to every PDF path (the Paged.js preview, Save as PDF and the accessible PDF), so the preview matches each export. The layer sits with the app's print CSS, before the book's stylesheets (the order `buildPagedDocument` already uses), so a book that sets its own print fonts overrides it, as Joseph's book does with Liberation Serif. It is the PDF's default typography, as `@page` size and margins already are, not a substitute for something the book got wrong.

## What the layer does

- `@font-face` rules for a serif, a sans and a monospace family, each with regular, bold, italic and bold italic (the monospace may need only regular and bold). Absolute URLs at the app's origin, as the Paged.js polyfill is loaded (`new URL('…', document.baseURI)`), so the accessible PDF's font matching (`collectFontFaces`, `loadFontFiles`) finds and fetches them like any book font.
- Rules that name them where the browser would otherwise choose, and nowhere else: the serif on `html`, the monospace only on the elements the browser already gives a monospace (`code`, `pre`, `kbd`, `samp`), and the `@page` margin boxes for page numbers and running heads, replacing `system-ui`. No rule on headings: a direct rule on `h1` beats a book that sets its font only on `body` by inheritance, so Joseph's book (Liberation Serif on `body`) would gain sans headings.
- Each rule names the bundled family first. The browser lays out in the first family installed on the computer, while the PDF embeds the first family in the list that has a file in the book; a list that puts a system font first lays out in one font and embeds another.

## Constraints on the fonts

- Licence that allows bundling with the app and embedding subsets in PDFs: SIL OFL 1.1 or similar. The licence files ship with the app.
- Static faces, not variable fonts: the writer registers fonts without naming an instance, so a variable font embeds at its default weight, and PDFKit's subsetter applies variations only to simple glyphs even when an instance is named.
- TTF (or OTF), not WOFF2. fontkit reads WOFF2, but PDFKit's subsetter copies raw `glyf` bytes by `loca` offset, and WOFF2 has a transformed `glyf` and no `loca`: embedding a WOFF2 throws `RangeError: Offset is outside the bounds of the DataView` at `doc.end()` (checked 2026-12-15 with PDFKit 0.20.2, fontkit 2.0.4). WOFF1 is untested.
- Coverage: each family must cover on its own every character a book uses, since a word resolves to one font file (fallback through several of the book's fonts is a later item in ACCESSIBLE_PDF_PDFKIT.md). Latin, Greek and Cyrillic with common punctuation, arrows and symbols is the realistic floor; Georgian, Arabic and Hebrew need that later fallback item, so a family with sister families for those scripts keeps the path open.
- Files live beside `paged.polyfill.js` at the app's origin, in `public/` (so the npm package carries them too). Every PDF path is already gated on HTTP, so `file://` loses nothing. The offline app needs them in the service worker's precache list (`src/pwa/sw-template.js`), where a missing file fails the install. Paged.js loads every declared face on every preview, used or not.

## Review findings (Fable, 2026-12-15)

- **The starter stylesheet defeats the layer.** `page.css` is linked after the layer and its unconditional `font-family` rules win; font matching is by name, so its families are reported missing as today. The same goes for Prism's theme (`extensions/prism/themes/default.css`, Consolas and Monaco). Paged.js drops `@media screen` blocks and unwraps `@media print` ones, so a starter that put its font stacks under `@media screen` would let the layer through in every PDF path. Existing books keep their copies of `page.css` (no refresh), so they would need a one-off edit to benefit.
- **Cascade order holds**: Paged.js keeps document order across stylesheets, so a book's own rules and `@page` margin-box rules override the layer at equal specificity.
- **Variable fonts**: PDFKit can pick an instance (`registerFont(name, src, family)` → `fontkit.create(src, family)`), but `write-pdf.js` passes none, and the subsetter applies variations only to simple glyphs, so static faces remain the constraint.
- **Font matching of the layer works**: `collectFontFaces` reads every sheet, absolute URLs survive, the blob pass leaves `http` URLs and `<style>` contents alone, and the fetch is same-origin. `loadFontFiles` has no `res.ok` check, so a 404 body would reach fontkit and throw; add one.
- **Books that name only generic or system families stay unexportable** unless the layer's families come first; say so on the card.
- **Other scripts**: today a missing family stops the export; with the layer it proceeds and lists the glyphs it drew as empty boxes, which is the intended behaviour but changes what an author sees.
- **Supersedes** "the book carries its fonts" and "no system-font fallback" in ACCESSIBLE_PDF_PDFKIT.md (Fonts, phase 0 findings) and the header comment of `src/lib/pdf/font-files.ts`; update them when this is built.

## Measurements (2026-12-15)

Characters from the text of 229 books (the newest copy of each EPUB in the author's Downloads plus the accessibility samples; 721 distinct characters, about 7 million in all), checked against every face of each family with fontkit. Sizes are the static unhinted TTFs (Noto from notofonts.github.io, Liberation 2.1.5).

| Family           | Faces | TTF     | Characters missing | Uses missing |
| ---------------- | ----- | ------- | ------------------ | ------------ |
| Noto Serif       | 4     | 1.9 MB  | 410                | 0.36%        |
| Noto Sans        | 4     | 1.7 MB  | 410                | 0.36%        |
| Noto Sans Mono   | 2     | 0.76 MB | 396                | 0.35%        |
| Liberation Serif | 4     | 1.45 MB | 398                | 0.35%        |
| Liberation Sans  | 4     | 1.6 MB  | 398                | 0.35%        |
| Liberation Mono  | 4     | 1.15 MB | 401                | 0.36%        |

- Both cover Latin, Greek and Cyrillic in every book. Liberation also covers the Hebrew used; neither covers Georgian, Arabic or CJK.
- What neither covers, by uses: Georgian 18,445 uses in 12+ books; symbols and arrows about 3,400–3,700 uses; CJK 1,561 uses in one book; Arabic 556 uses in 4 books.
- Noto Serif and Noto Sans lack the plain arrows (→ ← ↑ ↓ ↔), ♭, ♪, √, ∞, ≈, which Liberation has; both lack ↗ ↘ ✓.
- Noto has sister families for Georgian (Noto Serif Georgian, Noto Sans Georgian), Arabic, Hebrew and the symbols (Noto Sans Symbols 2, Noto Sans Math), for when the accessible PDF can fall back through several fonts. Liberation has no Georgian.
- Liberation Serif, Sans and Mono have the widths of Times New Roman, Arial and Courier New, and Liberation Mono has italics; Noto Sans Mono has none.

## Decision: the starter stylesheet (2026-12-15)

The starter `page.css` keeps its font stacks for screen only, inside `@media screen`, so EPUB readers keep the Iowan stack (which avoids Apple Books' bare-`serif` problem) and every PDF path gets the default layer. Done on branch `pdf-default-fonts`, uncommitted; it must not ship before the layer, or print falls to the browser's default serif. Consequence: PDF headings are in the default serif (the layer sets nothing on headings, and the starter's `sans-serif` headings are now screen-only). Existing books keep their copies and need the same edit to benefit.

## Decision: the fonts (2026-12-16)

Noto, for its sister families (Georgian, Arabic, Hebrew, symbols) once the accessible PDF can fall back through several fonts; serif headings. Files in `public/pdf-fonts/` with `LICENSE` (OFL) and `VENDORED.md`; the layer is `src/lib/pdf/pdf-fonts.ts`; the service worker precaches the ten files.

## Open

- Whether the fonts later become a print setting saved with the project (choice among bundled sets), so a book's PDF can be rebuilt as it was.
- Checks done 2026-12-16. Joseph's book (a copy with his local Liberation `@font-face` block) embeds only Liberation Serif, 225 pages. Line breaks match by construction (the writer places each word at its measured box); the fit correction (`Tc`) in a Noto book is 0.012 pt on 3 words, so the embedded Noto measures as the browser's. Extension stylesheets naming system fonts stopped the accessible PDF (Prism: "Consolas"); Prism, Fountain, LaTeX, PuzzleScript and Bricks now name them on screen only, with Noto in print where the look needs mono or sans (docs/EXTENSIONS.md "Fonts"). Books with an older copy of those extensions need it removed and re-added.
- PDF/UA check (2026-12-16): axesCheck now asks for an email address, so veraPDF 1.30.4 ran locally instead (`verapdf -f ua1`). The new book's PDF, Joseph's 225-page PDF and the Prism sample fail only clause 5, the PDF/UA identifier we leave out on purpose (`process/DECISIONS.md`, 2026-10-31). Prism's show-invisibles markers (␊ at 60% opacity, which Noto Sans Mono has no glyph for) drew as .notdef and failed clauses 7.21.7 and 7.21.8; the Prism theme now hides them in print, and the sample's card lists nothing. One word per paragraph in the sample carries a −0.5 pt per-glyph fit, probably a kerning pair the writer spreads over the word.
