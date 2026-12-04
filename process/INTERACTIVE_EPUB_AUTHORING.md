# Interactive EPUB authoring in SEED.html

Status: PARKED 2026-12-04, early discussion. The author is consulting people about their use cases for simple EPUB production before going further. Nothing is decided; options are deliberately kept open.

## Goal

Not a generic app platform: something in SEED.html that lets non-programmers make interactive content and publish it as EPUB. Djot is the likely syntax for expressing it (directives and blocks), with code blocks for whole engines as the PuzzleScript, Bricks and ABC extensions already do. Plugin-style UI that generates the plain-text representation is welcome (as photo regions already places regions on an image). The author describes it as "all unclear"; the aim of this record is to keep the options and the evidence together.

## What the platform allows

The evidence is the FXL probe: `process/FXL_PROBE.md` (method and findings) and `process/FXL_APP_BASELINE.md` (what a fixed-layout book can count on in Apple Books on iOS and macOS and in Lis-a on Android). The baseline: a classic script that loads modules with `import()`; book files read with `fetch` checking content not status; images giving real pixels; IndexedDB for state; touch areas claimed by cancelling touch events, acting on `pointerup`; no network; no reliable keyboard. Readium-based apps tolerate scripting rather than target it (same documents). Scope so far is fixed layout; reflowable was set aside as a different thing.

## Building blocks that hold across readers

Media: sound on a tap (audio-clips extension) and synthesised tones (Web Audio); images shown, revealed, cropped and layered (photo regions, `:detail:`); animation by CSS, canvas loops and scrubbing (Picklets), at 30 frames per second on iOS; WebGL 3D (Bricks).

Touch: tap (buttons, hotspots, flipping cards); drag (move pieces, scrub, rotate, draw a path) in claimed areas that leave the reader room to turn the page; freehand drawing with Pencil pressure (the Mkhedruli workbook); multi-touch reported but untested in a claimed area.

Logic: state in IndexedDB (answers, scores, progress, unlocks; per device, may vanish); pages of a spread and preloaded neighbours can talk; randomness, timers and counters; bundled engines through wasm and workers (PuzzleScript proves the pattern).

Navigation: ordinary links between pages and chapters (branching, level to level). Untested and important for game flows: whether a script can move the reader to another page itself (for example, on a solved puzzle). Add to the probe.

## Shaky or absent

Text input (works in Lis-a, nothing in macOS Books, untested on iOS): design input as tappable choices (letter tiles, number pads, multiple choice). Range inputs (disabled in macOS Books): build sliders from drag. Clipboard (iPad yes, Mac silent): not a building block. Speech synthesis (iOS only): use recorded audio. Network, camera, microphone, vibration and fullscreen: absent; everything lives in the book.

## Genres these combine into

Puzzles: grid puzzles (PuzzleScript), jigsaws and sliding tiles, memory and matching pairs, word search, sudoku, crosswords and anagrams with tap-in pads, mazes, logic grids.

Games: branching interactive fiction, dice and card games, pass-and-play board games on a spread, simple arcade games, escape-room books where each solved puzzle unlocks the next page.

Education: quizzes with feedback and score, flashcards with spaced repetition, handwriting practice, tap-to-hear vocabulary, labelled diagrams (tap to reveal, drag labels into place), sequencing, number lines and manipulatives, timelines and locator maps (place maps), rotatable 3D models, small simulations, music (tap notes, hear phrases).

Entertainment and picture books: animated picture books, sound boards, colouring pages, sticker scenes, dress-up, liner notes with a coverflow, step-by-step builds.

## A pattern worth testing

Most genres reduce to a handful of mechanics plus media: tap a thing (reveal, flip, play, choose); drag a thing to a place (match, label, order, build); draw (trace, colour, connect); state across pages (score, unlock, remember); media on cue. One option, not a decision: a small vocabulary of djot directives for the mechanics (tap, drag and drop targets, a reveal tied to a condition, a scoreboard, quiz and card blocks), with whole engines kept as code blocks, and a plugin UI that writes either.

## Existing pieces to build from

Extensions already in SEED.html: audio clips, photo regions with `:detail:`, Bricks, PuzzleScript (levels per chapter, when-solved link), reader choices, place maps, figures, djot pop-up footnotes. Test books: Picklets 2.0 (Lottie scrub, LEGO steps), the Mkhedruli practice workbook (canvas, Pencil), the WebGL and coverflow prototypes.

## What the probe suggests about SEED.html's script handling

Today (`src/lib/transform/xhtml-template.ts`, `src/lib/transform/spine-preview-manager.ts`): every JavaScript manifest item is linked into each chapter's head as a classic `<script type="text/javascript">` in manifest order, unless the chapter's frontmatter `scripts:` key narrows the list; `properties="scripted"` follows whether the chapter has any script. Five suggestions, none urgent, to weigh together with the authoring work.

Modules through a generated classic loader. Classic scripts are right as the default: they run in every reader. But a file with `import`/`export` linked as a classic script fails to parse everywhere, and `type="module"` tags never run in XHTML in any reader tested. The pattern that works is a classic script calling `import()`; SEED.html could generate that loader for files marked as modules (a manifest property, a frontmatter `modules:` key or an extension.json flag), letting modern libraries go into books without IIFE bundling. This is the book-side counterpart of `process/ESM_EXTENSION_SCRIPTS.md`, which covers only the authoring-time transform frame.

Checks for what the preview lets through. The preview is the most permissive runtime a book meets (network, localStorage, working blob URLs, status-200 fetches, one window reused through `document.open`), so code that passes there can fail in Books. Static checks in the existing checks system could flag the patterns the probe saw fail: `URL.createObjectURL` and `createImageBitmap(Blob)`, module tags and import maps, `response.ok` or `status === 200` tests on book files, `instantiateStreaming`, remote URLs, `click`-only handlers in interactive areas, localStorage without a fallback. A strict-reader preview mode (no network, opaque origin, no blob URLs for book scripts) is the costlier alternative.

A shared book runtime for extensions. PuzzleScript, Bricks and the Mkhedruli workbook each reinvented the same workarounds. One small library shipped once could provide: claiming a tap or drag area (touch events cancelled, action on `pointerup`), a storage helper over IndexedDB with fallbacks, loading book images as real pixels, sizing from the declared viewport and measuring again, and reading a book file whatever status comes back. It is also the natural foundation for the authoring mechanics above.

Link scripts only where they are needed. Readers run pages ahead and both halves of a spread, so every script in every chapter means every page pays every script's set-up. The `scripts:` frontmatter helps only authors who use it; since extensions know which elements their scripts act on (as the scripted-token selectors in `spine-preview-manager.ts` already do), SEED.html could link an extension's script only into chapters containing its markup.

Treat `epubReadingSystem` as a hint. Lis-a lacks it and Readium's mobile toolkits have not implemented it since 2019; extension code must not require it.

## Open questions for when this resumes

- Which use cases the consulted people bring, and which genre to prototype first.
- Directives versus code blocks versus plugin UI, per mechanic.
- Whether shared state across pages needs a book-level model (variables, conditions) in djot.
- Whether a script can navigate the reader (probe test owed).
- Whether reflowable comes back into scope for any genre (button-first only, per the touch findings).
