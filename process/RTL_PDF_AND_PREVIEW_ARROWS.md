# Right-to-left PDF, and page-turn arrows that follow the book

Status: PLAN (2027-01-02), reviewed by Fable, revised, and built the same day. Step 1 of support for other writing systems. Vertical text, sample books, and trying them on devices are later steps.

## What an author sees today

- **A PDF or print preview of an Arabic or Hebrew book loses text.** Each run of pages comes out as a single page, and the rest is laid out past its left edge. In one Arabic test chapter, 7 of 12 paragraphs were off the page. Nothing warns the author.
- **The preview's arrows go the wrong way in some books.** In a Japanese book with vertical text and Page Progression set to Right to Left, the left arrow should go to the next page. It goes back.

## Causes

**PDF.** Paged.js finds the end of a page by pouring the chapter into a column the size of the page and looking for the first text that lands to the right of it (`findOverflow` and `textBreak` in `public/paged.polyfill.js`). `buildPagedDocument` puts `dir="rtl"` on `<html>`, the page content inherits it, and in a right-to-left container the browser puts extra columns on the left. Paged.js never looks there, so it never ends the page. An Arabic chapter inside a left-to-right document paginates properly, because only the direction of the container matters.

**Arrows.** `buildReadDocument` (`src/lib/reader/read-preview.ts`) works out the page direction from the chapter's language alone. The packaged book uses the Page Progression setting first, and the book's language when that is Default (`src/lib/epub/opf-utils.ts`, where the spine is written). So the preview and the finished book can disagree.

## Change 1: paginate right-to-left books

Add two rules to `src/assets/universal/print.css`:

```css
/* Paged.js looks for a page's overflow on the right, so its page containers
   stay left to right, and what is in them keeps the book's direction. */
.pagedjs_page_content,
.pagedjs_footnote_inner_content {
  direction: ltr !important;
}
html[dir='rtl'] .pagedjs_page_content > div,
html[dir='rtl'] .pagedjs_footnote_inner_content > * {
  direction: rtl;
}
```

The first rule fixes the pagination. It is `!important` because a book rule such as `[dir="rtl"] div { direction: rtl }` would otherwise bring the fault back. The second keeps the text as it is today: without it, footnotes, and imported chapters that don't name their language, would turn left to right.

The print preview, Save as PDF and the accessible PDF all use `buildPagedDocument`, so all three are fixed together.

**Found while building: Firefox needed a change to Paged.js too.** Firefox (seen in 137) doesn't wrap a right-to-left line with a number or a Latin word in it when the paragraph has any `::first-letter` style, and Paged.js gives one to every paragraph carried over a page, to stop drop caps repeating. Text still ran off the page there. Patch 6 in `patches/paged.polyfill.md` leaves right-to-left books out of that rule. The cost is a repeated drop cap in a right-to-left book that uses them, where the paragraph runs over the page.

**Tried already**, in Chromium, with the app's own `buildPagedDocument`:

- The first rule alone: two chapters of numbered words (paragraphs, one longer than a page, a list, a table) gave 12 pages in Arabic and 12 in English, with all 1,556 words present once. Fable repeated this for Arabic, Hebrew and English, and found the cover page and left and right pages unchanged.
- Both rules, with a book rule that fights them, a chapter that doesn't name its language, and footnotes: 6 pages in place of 2, all 720 words present once, and everything still right to left.

**Left alone: mirrored margins.** In a right-to-left book, Paged.js also swaps the left and right page margins. A wide right margin set in the print settings comes out on the left, and a book's own `@bottom-left` text appears on the right. It does this today, and this change neither causes nor cures it. Books made so far may have allowed for it, so it should be decided separately.

## Change 2: arrows follow the book

- Move the rule the spine already uses (Page Progression if it is set, otherwise the book's primary language) into one function beside `isRtlLanguage`, and have the spine writer use it, with no change to what it writes.
- That function returns right to left, left to right, or nothing, because the spine leaves the attribute out when there is nothing to say.
- Pass the result from `App.svelte` through `PreviewPane` and `PreviewSurface` to `buildReadDocument`, as a page direction, in place of the one it works out from the chapter's language. The chapter's language is still passed, because foliate uses it for the text.
- The on-screen arrows and the arrow keys both go through foliate's `goLeft` and `goRight`, so both follow.
- Swap the labels on the two arrow buttons when the book turns right to left (`PreviewPane.svelte`). The left one is always called "Previous page" today, which is already wrong in an Arabic book. The words are translated already.
- The preview is rebuilt on returning from Metadata, so a changed setting shows then. For a change made while the preview is open, such as over the seed-bridge, the render effect in `PreviewSurface.svelte` must also read the new value.

This also changes a chapter whose language differs from its book's: an English chapter in a Hebrew book will turn pages as the Hebrew book does, which is how the finished EPUB behaves. The reverse is also true of an Arabic chapter in an English book.

**Tried already:** giving the vertical Japanese sample a right-to-left page direction makes the left arrow go forward.

## Tests

- **Pagination, in a real browser.** The fault is in layout, so the unit suite cannot show it. A test in `src/lib/pdf/` builds an Arabic, a Hebrew and an English chapter of numbered words with `buildPagedDocument`, lets Paged.js run, and checks that there is more than one page, that every word appears once and in order, and that no text lies outside its page. It also covers footnotes, a chapter that doesn't name its language, and the book rule above. It must fail without the CSS.
  - It joins `npm run test:storage`, by adding `pdf` to the `include` list in `vitest.config.storage.ts`, and runs in Chromium, Firefox and WebKit.
  - The test page needs a `<base href>` at the server's root, or Paged.js isn't found and the test hangs.
  - It writes the document as HTML with `document.write`, as the app does. Served as XHTML, Paged.js behaves differently.
- **Page direction:** unit tests for the shared function (each setting, with a right-to-left and a left-to-right language) and for `buildReadDocument`. The existing spine tests must pass unchanged.
- **Arrow buttons:** a browser test in `npm run test:plugins` that the left button is "Next page" in a right-to-left book and turns to it.

## Checks before the pull request

- `npm run validate`, then `npm run build && npm run check:held-book`, `npm run test:storage` and `npm run test:plugins`.
- On staging: the PDF of an Arabic or Hebrew book from desktop Chrome, Safari and Firefox, and from an iPad; the accessible PDF; and an existing English book's PDF, which should be unchanged.
- No reader of Arabic or Hebrew is needed for this step: missing text and page order can be checked by numbers in the text.

## Order of work

One branch and one pull request, with two commits that can be taken separately: the PDF, then the arrows. Two changelog lines:

- PDFs and print previews of Arabic, Hebrew and other right-to-left books keep all their text.
- The preview's page-turn arrows follow the book's Page Progression setting.

## Not in this step

- PDF pages of vertical text. They lose text, and did before this work: seen on an iPad (2027-01-02) as a column cut through the middle. Paged.js's page is a CSS grid, and a vertical `writing-mode` on `<html>` turns it on its side, so the text area is as wide as the page is tall, its lines are only as long as the page is wide, and the last columns hang off the left edge. A trial put the page boxes back to horizontal and kept only `.pagedjs_page_content` vertical, with `column-width` set to the page's height. In Chromium every paragraph was then on its page; WebKit kept them all but cut the lines short, so it needs more work.
- A setting for vertical text, and markup for Japanese conventions.
- Default styles for Arabic and Hebrew, such as quotations not set in italics.
- The accessible PDF's warning about text off the page (`overflowPages` in `src/lib/pdf/page-description.ts`) looks only right and down. Looking left and up as well would also flag text that books hide off-screen on purpose, so it needs its own design. The browser test guards this fault meanwhile.
- Fonts: the PDF's built-in Noto fonts have no Arabic, and no Hebrew (`process/PDF_DEFAULT_FONTS.md`), so a book needs its own font for the accessible PDF.

## Fable's review

Verdict: approve with changes. It confirmed both causes and the approach. All of its required changes are in the plan above: the second CSS rule, the arrow labels, the details of the browser test, and the off-page warning, which the first draft widened and this one leaves out. `!important`, the three outcomes of the shared function, the re-rendering note and the wider account of mirrored margins also came from it.

Not checked in the review: Firefox and Safari (the browser test has since covered both engines), the accessible PDF from start to finish, and a footnote that splits across pages in a right-to-left book.
