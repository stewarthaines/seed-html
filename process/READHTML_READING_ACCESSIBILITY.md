# Reading accessibility in READ.html

Status: evaluation done 2026-12-15 (automated, Chromium and Firefox); findings 1 to 4 fixed on read-html branch `reading-a11y` (unmerged, unpushed), with the owner's decisions of 2026-12-15; VoiceOver pass by hand still owed.

## Question

Can a person using a screen reader, the keyboard alone, enlarged text or high contrast read a book in READ.html from start to finish in a desktop browser? The app's own chrome already passes axe in the e2e suite; this asks about reading the book itself.

## Method

The plan was drafted here and refined by a Fable review against the code. The review's main corrections: the four `2025_epub_samples` books are output from an older version of the app, with faults of their own, so they would mostly report book faults; per-book axe audits the book, not the reader; the real questions are the section boundary, focus after navigation, position announcement and key handling.

READ.html 0.15.1 `dist/` was served over http with the books from a local CORS server and opened by `?book=`. Playwright scripts checked the accessibility tree of the book frame against the source, axe reach into the frame (a planted alt-less image), keyboard focus and paging, Contents and footnote navigation, key handling on controls inside the book, reflow at 320 CSS px with the largest font and WCAG 1.4.12 text spacing, dark theme and forced colours. The standalone build has no service worker, so every section went through the srcdoc route.

## Books

- **Reader Accessibility Sampler** (built for this in production SEED.html with the current djot pipeline, Audio Clips, ABC Music (abc2svg) and Score player; valid EPUB): prose with footnotes and links, languages (Georgian, Latin-script Georgian, French, German, Arabic and Hebrew right to left, one untagged Georgian word), two audio clips and a native audio player, an SVG figure, a table and a playable two-part score.
- **Life on the Mississippi** (SEED.html, djot): the clean control for long chapters, plates and footnotes.
- **Georgian Language Sampler 42**, **Letter from Kenya 24** (older app output): known-bad baselines only.

## What works

- Book content reaches the accessibility tree intact: headings, lists, quotations, alt text, table headers, `lang` on elements and paragraphs, and `dir=rtl`.
- axe in the existing e2e test does reach inside the section frame (the planted image was reported).
- Tab moves from the toolbar into the book and through its links, clip buttons and controls; the page turns to follow focus to a link on a later page.
- The toolbar Back button returns from a footnote to the place it was opened from.
- Clip spans become keyboard buttons (Enter and Space play and stop); every score-player control has an accessible name.
- At 320 CSS px with the font at its 150% maximum and the WCAG text-spacing overrides: no horizontal scroll, no clipped text, nothing wider than the column.
- Forced colours and the dark theme render legibly.

## Reader findings

1. **Audio and video controls lose their keys.** With focus on a native `<audio controls>`, Space and the arrow keys turn the page (into the next chapter, in Chromium) as well as or instead of working the player. Both browsers. `keyIsClaimed` in `src/lib/reader/keys.ts` has no case for media elements.
2. **Choosing a Contents entry gives no feedback to a screen reader.** The drawer stays open (by design, docs/SPEC.md), focus stays on the entry, and nothing announces that the book moved. Escape returns focus to the Contents button, not to the book. Open question for the owner: should the jump be announced, or should closing the drawer after a jump put focus in the book?
3. **Following a note marker leaves focus behind.** Enter on a note marker turns to the note, but focus stays on the marker, which is now off-screen; the next Tab starts from there.
4. **Nothing says where you are.** The page title stays "READ.html" for every book, every section frame is titled "Book content", and there is no announcement of chapter or position.

## Book and extension findings (SEED.html)

- Clip buttons do not expose their playing state (no `aria-pressed`); the playing state is a class only.
- Score part buttons read the voice ids ("T", "B") when a score has no `parts:` names, even where the voices have `name=` labels; each engraved line's image is labelled only "Line 1", "Line 2".
- The older books have no language marks, images without alt and click-only clips; they are not evidence about the reader.

## Not reliable from automation

- axe `color-contrast` inside the section frame reports failures in the dark theme (ratios around 1.03 and 2.38) that the screenshots contradict: the frame's background is transparent over the reader's, which axe cannot see across the frame boundary. Judge contrast by eye.
- Real browser zoom (Cmd-+) is not what a Playwright viewport does; reflow was checked at 320 CSS px instead.

## Owed by hand

A VoiceOver pass, Safari first, then Chrome, on the sampler and Mississippi, about 30 minutes: read-all from a chapter's start (does the page follow, what happens at the chapter's end), rotor headings (does a jump realign the page), a footnote out and back, a Contents jump then read-all, quit and reopen (is the place kept), Georgian text (needs a Georgian voice installed first). VoiceOver AppleScript control is off and stays off, so this is not automated.

## Fixes

On read-html branch `reading-a11y`, one commit per finding, each with unit and e2e tests and a docs/SPEC.md line; validate passes and the Chromium and Firefox e2e suites pass apart from the catalog tests that also fail intermittently on the 0.15.1 source under load.

- 762a415, finding 1: audio and video players with controls, and ARIA widgets that move with arrows (slider, spinbutton, scrollbar, tab, radio, option, menuitem, treeitem, gridcell, combobox), keep every key; the book no longer pages under them. Checked on the sampler in both browsers.
- d654766, finding 3: the reader handles foliate's link event itself, goes to the target and focuses it (the fragment's element, given tabindex -1 if not focusable, or the chapter's body for a whole-chapter link). On the sampler, Enter on a footnote marker now puts focus on the note.
- a283fe6, finding 4 in part: the window title is "<book title> — READ.html" while a book is open and "READ.html" again in the library. The section frame keeps the name "Book content": it sits inside the "Book" landmark, and eight e2e files find the frame by that name.

- 5e0b29a, owner's decision: Back from a followed link returns focus to the link (the note marker) as well as its page. The reader keeps, step for step beside foliate's history, the link each step was followed from.
- 716b5c0, finding 2, owner's decision: choosing an entry in the contents drawer closes it and moves focus into the book where the entry leads. Pinned beside the book (wide windows), the column stays and focus stays on the entry, for skipping between chapters.

- SEED.html (uncommitted), found in the owner's first look at the sampler: the Score player's ▶ icons were empty in READ.html without a served book, because the icons file was named in `data-sp-icons`, which READ.html does not rewrite, and a chapter-relative path resolves against the reader page there. The transform now writes it as `data-src` on the body, which READ.html's content contract already rewrites to a blob: URL; checked with a patched sampler in Chromium and Firefox. Books need the extension removed and re-added. The missing ⚙ was by design: the sampler has no settings chapter.

## Decisions (2026-12-15)

- Contents: the behaviour follows the pin. Pinned, a choice leaves the column open; as a drawer, a choice closes it and focus moves into the book.
- Back from a note puts focus on the note marker.
- Page turns stay unannounced for now; revisit once there is VoiceOver experience to judge the noise.

## Open

- The SEED.html extension findings (clip playing state, part names from voice names, line labels) are separate work in this repo.
- The VoiceOver pass by hand.
