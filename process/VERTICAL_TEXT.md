# Vertical text: one setting, and PDFs that keep their text

Status: PLAN (2027-01-02), reviewed by Fable and revised. Change 1 is built; change 2 is not started. Step 3 of support for other writing systems, after `process/RTL_PDF_AND_PREVIEW_ARROWS.md` (pull request 21), which it builds on.

## What an author sees today

A Japanese or Traditional Chinese author who wants vertical lines, running top to bottom with columns from right to left, has to:

- write `html { writing-mode: vertical-rl; }` in a stylesheet,
- set Page Progression to Right to Left by hand, or the book opens and turns the wrong way,
- know that the contents page needs its own rule, or it stays horizontal.

Then the PDF loses text. On an iPad a column was cut down the middle, and the columns past it were gone.

What works already, tried in Chromium and Safari's engine with the vertical sample book: the READ.html preview, and READ.html itself, which lays out the pages and turns them the right way.

## What the author will see

- **One "Reading Direction" setting**, in place of Page Progression, in Book, Rendition Properties: Automatic (from the language), Left to Right, Right to Left, and Vertical. Vertical is offered only when the book's language is Japanese, Chinese or Korean, or when the book is already vertical, so nobody else meets it.
- Choosing Vertical does everything: the chapters, the contents page, the side the book opens from, and what Kindle needs.
- PDFs and print previews of vertical books keep their text on the page. Footnotes, and long tables in Firefox, are the exceptions, listed below.

Vertical means `vertical-rl`, the form used for Chinese, Japanese and Korean. Mongolian's `vertical-lr`, where columns run left to right, is left out until someone needs it: the reader engine handles only `vertical-rl` properly.

## Change 1: PDF pages of vertical text

**Cause.** A vertical `writing-mode` on `<html>` or `<body>` reaches Paged.js's own page boxes, which are a CSS grid, and turns them on their side. The text area becomes as wide as the page is tall, so its last columns hang off the left edge, and its lines are only as long as the page is wide.

**Fix.** Keep the page boxes horizontal and only the text area vertical. Then text that doesn't fit goes into a further column below, which is where Paged.js already looks.

- In the `before` hook of `buildPagedDocument`, before Paged.js starts, read the computed `writing-mode` of `<body>`. If it is vertical, mark `<html>` with `data-seed-vertical`.
- Rules in `print.css` under that mark: `<html>`, `<body>`, and Paged.js's own page, margin and footnote boxes are held horizontal; `.pagedjs_page_content` takes the marked writing mode, with its `column-width` and `height` set to the height of the text area. The height has to be given outright: with only the column width, WebKit takes the window's height instead and loses text.
- **Images** are limited to the height of the text area and to its width less 4em. These are limits only, so a small picture set to a size by the book, such as a rare character in a line, keeps it. The 4em matters. A wide picture at the full width, plus the space around its paragraph, is thicker than the page and can never fit: Chromium then prints the following text twice, and WebKit slices the picture across pages.
- **The cover page** keeps its horizontal layout and is left out of the image limit, or the cover shrinks and leaves a white strip.

Every rule is under the mark, so horizontal and right-to-left books are untouched. Reading the computed style means hand-written CSS and imported books are fixed too, when the rule is on `<html>` or `<body>`, which is where Apple requires it. Paged.js is not patched.

**Tried already**, with the app's own `buildPagedDocument`, in Chromium, Firefox and WebKit: numbered sentences in short paragraphs, a paragraph longer than a page, a list, several chapters, custom margins, page numbers and a running header, a wide and a tall image after text, and a cover. Every number appeared once, in order, on the sheet. Without the fix, the prose runs off the sheet in all three.

**Known limits**, in PDFs only. The footnotes and the Firefox table go wrong today as well; the other three were seen only while trying the fix:

- **Footnotes made with `float: footnote`** still break: pages end far too early and some text leaves the sheet. Paged.js works out footnote space on the assumption that lines are horizontal, so this needs a patch to it. SEED.html writes no such footnotes itself; only an author's own CSS does.
- **A long table in Firefox** stays on one page and runs off it. Chromium and Safari's engine split it.
- **A horizontal chapter inside a vertical book** can run off the sheet in the whole-book PDF. Its own Chapter PDF is fine.
- **An unbreakable block thicker than the page**, such as a wide picture inside a padded, bordered quotation, can still repeat text in Chromium.
- **Vertical text set only on an inner element**, not on `<html>` or `<body>`, is not recognised.

**The accessible PDF** can't draw vertical text: it places each word as a horizontal run. It will say so with the mechanism it has, by listing `writing-mode: vertical-rl` under "Not in this PDF yet". Save as PDF is the way to print these books.

## Change 2: the setting

**Where it is kept:** in the book's package file, as `<meta name="primary-writing-mode" content="vertical-rl"/>`. This is Kindle's own name for it: Amazon's guidelines say to use `vertical-rl` for right-to-left page turning in Chinese, Japanese and Korean books. The app already reads and writes this tag as custom metadata, and has a switched-off row for it there. The setting edits that same entry, through `getCustomMetaValue` and `setCustomMetaValue`, with one helper that answers "is this book vertical?". It is not a second field: two places to keep one value could disagree, and import, export and the package view need no change this way. Leaving Vertical removes the tag.

**In the metadata forms.** Text direction and page turning are not edited apart, because vertical text with pages turning left to right is a mistake, not a choice. The one setting writes both values: Vertical sets the writing mode tag and clears any explicit page progression; the other three set the page progression as today and remove a `vertical-rl` tag. The "Kindle: primary writing mode" row under Custom metadata is no longer shown for reflowable books, nor is the tag listed there as discovered when it is `vertical-rl`. Fixed-layout books keep the row, because Kindle comics use its `horizontal-rl` value. Any other value found in an imported book stays visible and untouched.

**What follows from it:**

- **Chapters.** `generateXHTMLDocument` puts `<style data-seed-writing-mode="vertical-rl">html { -epub-writing-mode: vertical-rl; -webkit-writing-mode: vertical-rl; writing-mode: vertical-rl; }</style>` in `<head>`, before the book's stylesheets, so an author's own rule still wins for a chapter that should be horizontal. Apple requires it on `<html>` or `<body>`, with one direction to a file.
- **PDFs and print previews.** These keep only a chapter's stylesheet links and its body, so a `<style>` in its head would be lost and the PDF would come out horizontal. `chapterToSection` therefore looks for the marked style, and `buildPagedDocument` writes the same rule ahead of the book's stylesheets. Taking it from the chapter, not the setting, means the PDF always matches the chapter.
- **Contents page.** The same style in the generated `nav.xhtml` and in one written by hand. Apple asks for it there separately.
- **Page Progression.** When it is Default, a vertical book turns right to left. `pageProgression`, added in pull request 21, takes the writing mode as well, so the spine and the preview's arrows follow together. An imported book that is vertical but explicitly left to right keeps its own value until the author chooses again.
- **Changing it** renders every chapter again straight away, as changing a translation does, because each stored chapter carries the style. It happens only when this value changes, not on other metadata edits.
- **Chapters without a text source**, as in an imported book, are never rendered by the app, so they keep their own CSS. If a book has only such chapters, Vertical can't be chosen or removed there.
- **Translations.** The writing mode is kept with each language edition, as the title is. Otherwise a Japanese book switched to its English edition would stay vertical and turn right to left. A new edition in a language outside the three starts horizontal.

A fixed-layout book isn't offered Vertical, and its pages never get the style: they are placed by hand.

The language check looks at the main part of the language tag, and includes the codes for Cantonese (`yue`) and Classical Chinese (`lzh`).

A book that already has the tag will turn right to left from its next export, if Page Progression is Default. The changelog says so.

**The editor stays horizontal.** Authors commonly type Japanese in horizontal lines, and a vertical text box behaves differently in each browser. Only the book is vertical.

## Tests

- **PDF pages**, in `src/lib/pdf/rtl-pages.browser.test.ts` (Chromium, Firefox and WebKit): vertical from `<html>` and from `<body>`, a paragraph longer than a page, a list, a cover, and a wide and a tall image with text after them; a table in Chromium and WebKit. Every number once, in order, on the sheet of paper, and the text area upright. They measure against the sheet, not the text area as the right-to-left tests do: today the text area itself is on its side, so that check passes with the bug present. The tests must be seen to fail without the fix.
- **Unit tests:** the tag set, changed and removed, with other custom metadata left alone; the style in chapters and both kinds of contents page, before the stylesheets, and absent in fixed layout; the style carried into the PDF document; `pageProgression` for each combination; switching translation there and back; when Vertical is offered; each of the four choices writes both values.
- **Setting to preview**, in a browser test: choosing Vertical renders the chapters again, the left arrow goes forward, and the print preview is vertical.
- EPUBCheck on a packaged vertical book.

## Checks on staging

- The vertical sample from step 1: Chapter PDF from an iPad, and desktop Chrome, Safari and Firefox.
- A new Japanese book with the setting on: the previews, then the packaged EPUB in Apple Books and READ.html, and Kindle Previewer if it is to hand.
- An existing English book: its package and its PDF unchanged.

Nobody needs to read Japanese for these. A Japanese reader should later judge the line spacing, punctuation, heading sizes and how numbers sit in the lines.

## Order of work

Two pull requests, so that the fix can ship without the setting.

1. PDF pages of vertical text. Changelog: "PDFs and print previews of books with vertical text stay on the page."
2. The setting. Changelog: "Books in Japanese, Chinese and Korean can have vertical text, with one setting for the chapters, the contents page and the way pages turn."

## Not in this step

- Step 4, when an author wants them: ruby (small readings beside characters), short numbers set upright in a line, and emphasis by dots in place of italics.
- Default styles for vertical books: fonts, line spacing, and quotations without italics.
- Extensions whose styles assume horizontal lines, such as audio clips and figures.
- Vertical text in the accessible PDF.
- Footnotes in vertical PDFs, which need a patch to Paged.js.
