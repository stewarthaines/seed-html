# Drawings in the accessible PDF

Status: plan, 2026-12-23, reviewed by Fable (whose test script drew a sample score this way with PDFKit) and then simplified. Phase 1 is built on branch `pdf-svg-scores` (`src/lib/pdf/svg-drawing.ts`, `drawDrawing` in the writer). The bulletin's scores were checked by eye in its Firefox export on 2026-12-23, after `%%vocalfont Sylfaen 16` was added to each. veraPDF then found each score line tagged as a figure of its own inside the labelled one; everything inside a picture is now part of that one figure. Follows "Inline `svg`" in ACCESSIBLE_PDF_PDFKIT.md, "Later, for other books". The book that asks for it is Polyphony Bulletin #39.

## Problem

The bulletin's accessible PDF is missing its five blocks of score: the measuring (`src/lib/pdf/page-description.ts`) lists an inline `svg` on the card and draws nothing.

## What a score is made of

From the bulletin with the current abc2svg extension (measured over the bridge 2026-12-23) and a few bars engraved in Node:

- Each block is a `div.abc2svg-container` with `role="img"` and a label ("Musical score 1 of 5"). It holds three variants, of which print CSS shows `full`: 18 `svg` elements in the five blocks, one for each engraved line, sized by `viewBox` and CSS.
- Only `path` and `text`, inside `g` with `transform`; grace notes have a `transform` of their own on the `text`. A tempo mark mixes fonts in one `text`, with a Bravura note in a `tspan`. No gradients, masks, clips or images in the sample. The bulletin's source also defines an empty symbol (`%%beginsvg`), so expect `defs` and perhaps `use`.
- Paths are strokes or fills in `currentColor`, some with `stroke-dasharray`. Stroke styles come from a `style` element inside the `svg`, so only computed style is reliable.
- Notes, clefs and rests are characters in Bravura, in one `text` with a list of `x` and `y` values, one for each character.
- Lyrics and voice names are `text` in `font: … text, serif`: no font the book carries.

Bravura is a WOFF2, which PDFKit's subsetter can't embed (PDF_DEFAULT_FONTS.md). fontkit does read glyph outlines from it (checked with the notehead, U+E0A4), so notes can be drawn as paths with no music font in the PDF.

## Fonts: the book names them

The writer draws each word in one file, the first family in its list that has a face. That stays. The bulletin mixes Georgian and Latin, but never inside a word, and the Sylfaen it carries should have both, so the book names it where it's needed:

- **The running header**, by an `@page { @top-center }` rule in `page.css`. The rule repeats `content: string(chapter-title)`, because Paged.js treats a margin box whose last rule has no `content` as empty. Every header in the book is then in Sylfaen.
- **The lyrics**, by `%%vocalfont` in the ABC, which is the format's own way (DECISIONS 2026-08-05). Not tried yet.

A word that mixes scripts beyond one font, or a character its font lacks, stays on the card for the author to act on.

## Phase 1: scores as vectors

**Measuring.** For each visible `svg`, the core adds one `drawing` item to the page, holding a flat list of parts. Every part has its geometry in the element's own units and one matrix from there to page points, which the writer applies whole, so stroke widths, dashes and glyph sizes scale with it.

- `path`: the `d` string and the computed fill, fill rule, stroke, stroke width, dash, cap and join. `line`, `rect`, `circle`, `ellipse`, `polyline` and `polygon` become paths in the core.
- `glyphs`: characters in a font the PDF can't embed, or in the private use area, each with its position (`getStartPositionOfChar`), for the writer to draw as outlines.
- `text`: any other text, one run for each piece the `svg` places: its start, measured length, font, size and colour. The writer fits it to that length by scaling it, since Noto may stand in for the browser's font and closing up its letters crowds them. Placing its letters one by one would space Noto by another font's widths.

The choice between `glyphs` and `text` is made for each text node from its parent's computed style, not for each `text` element, because of the tempo marks.

**The matrix.** `getCTM` from the element to its `svg`, then the `svg`'s box from `getBoundingClientRect` through the existing page scaling. `getScreenCTM` would do it in one step, but Firefox may ignore CSS transforms on the HTML around the `svg`. Tried 2026-12-23 in Chrome 159 and Firefox 151 (Playwright), in a page scaled to 80%: a score redrawn from the measurements matched the original to within a pixel in both.

**Not drawn, and not a problem.** `defs`, `symbol`, `style`, `title` and `desc` draw nothing themselves, so they are passed over. The bulletin defines an empty symbol in every block, and its `!lift!` marks are a `use` of it. While an `svg` is measured, each `use` is replaced by a copy of what it refers to, so the browser places and styles it, and then put back.

**Generic families.** Inside an `svg`, a family list with no face in the book falls to its generic name, and `serif`, `sans-serif` and `monospace` stand for the app's Noto faces. Without this abc2svg's default `text, serif` would count as a missing font, and books with scores that export today would stop. It is the one exception to "a font with no face is a problem, not a substitute" (ACCESSIBLE_PDF_PDFKIT.md); record it in DECISIONS.md when built. In running text a generic family stays a problem, because the browser's own font decided where the lines break. In an `svg` every syllable has a position already, so the substitution can't move the layout.

**Tags.** An element with `role="img"` is one `Figure`, its `Alt` the `aria-label`, holding every drawing in it. An `svg` outside one is a `Figure` named by its `aria-label` or `title`. An `aria-hidden` one is drawn as an artifact: a playing score hides its title and composer line that way, and the measuring's rule of passing over `aria-hidden` elements would leave the line off the page. One with no name is a `Figure` with no `Alt`, so a checker reports it. A playing score (`role="group"`) has a labelled `svg` for each line, so it is one `Figure` a line.

A `Figure` needs a `BBox` round everything in it, and the writer sets it from the last image drawn, so it has to grow. A score that runs over a page end becomes one `Figure` on each page, since a `BBox` belongs to one page. Paged.js gives both parts one `data-ref`, so the key needs the page in it, as a `Link`'s has.

Lyrics carry a `Lang` when the markup gives one; abc2svg writes none, so today they count as the chapter's language.

**What it doesn't know.** An `svg` with anything else that draws (a `use` of something with a view box, `opacity`, gradients, patterns, masks, clips, filters, `foreignObject`, `image`, text on a path) is left out whole and listed on the card, as now, never drawn in part.

Ships when the bulletin's scores match the print preview in Chrome and Firefox, and veraPDF reports nothing new (it needs installing again). A lyric character its font lacks would fail that, so the bulletin's lyrics need their `%%vocalfont` first.

## Phase 2: pictures for the rest

An `svg` phase 1 leaves out is drawn as a picture at print resolution, down the path SVG files in an `img` already take (`image-files.ts`). The copy has to carry its measured size, its computed styles and its fonts as data URLs, because an SVG loaded as an image sees neither the page's stylesheets nor its fonts. Build it when a book needs it; nothing in the bulletin does.

`canvas`, `video` and `audio` stay on the card.

## Declined

- **A font for each character**, falling back through the book's fonts (this plan's first phase until 2026-12-23). It meant rewriting how the writer draws a word, changing the message between core and plugin, and substituting fonts nobody named, for one book that can name a font holding both scripts. It stays on the later list in ACCESSIBLE_PDF_PDFKIT.md.
- **`svg-to-pdfkit`**: general, but last published in 2022, and it brings its own font handling where ours already exists. Scores use a small part of it.
- **Pictures first**: they soften when enlarged, and need the packing of styles and fonts that vectors avoid.

## For the author, not the plugin

"Musical score 1 of 5" says what is there and not what it sounds like. A `T:` line in the ABC gives a score a real title, and in the bulletin the lyrics and translation follow as text.
