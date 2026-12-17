# Preview hot reload

Started 16 December 2026. Status: phases 0–2 built and merged to main 17 December 2026, checked in Chrome, Firefox and Safari; phases 3 and 4 and the refinements under "Parked" are parked.

## Why

Every edit rewrites the whole preview document. `PreviewSurface.svelte` `updatePreviewContent` pauses all media, calls `document.open()/write()/close()`, then restores the scroll position from an anchor element. The author loses three things on every debounced render: playing audio stops (clip player, score player), script-built state starts over (score-player controls, a Bricks WebGL scene, PuzzleScript, reader choices), and the scroll position is restored by estimate (the `requestAnimationFrame` restore in `handleIframeLoad`), which drifts when content above the anchor changes height or loads late.

The author's goal (16 December 2026): keep the scroll position and media state across edits. Render time is acceptable as it is. The per-book choice of text and DOM transforms must stay fully general.

## The idea in one paragraph

Run the pipeline exactly as now, producing the full chapter document. Instead of rewriting the iframe, compare the new output with the previous output (not with the live DOM), find the changed elements, and replace only those in the live document. Untouched elements keep their DOM nodes, so their media keeps playing, their script enhancements stay attached and the page does not move. When a change touches content a reading-system script enhances, or is otherwise unsafe to patch, do the full rewrite exactly as today.

## Why diff output against output, not against the live DOM

Reading-system scripts add nodes the output never had: the score player inserts a row after `p.score-start` and a gutter inside each `.abc-line`, Bricks puts a canvas in its stage. A live-DOM morph (morphdom, idiomorph) would see those as extra nodes and remove them. Comparing the previous output with the new output sees only what the author changed; the live document is touched only at the changed elements.

## What is compared

The string compared is the one actually written: the output after `withPreviewHead(withBase(…))`, since the rendered-head bookkeeping tracks only the author's head fragment, not the extension preview heads. It is parsed with `DOMParser` as `text/html`: the written string is `XMLSerializer` output, which `document.write` into `about:blank` and `DOMParser` read alike.

The baseline (previous parsed output) and the node map below belong to one written document, keyed on its `body` as `handledBodies` already is, and are set only in `updatePreviewContent`. Two preview surfaces can show the same chapter, and rewrites also happen outside the edit path (the settle-check retry, the stamp heal, the iframe rebuilt on a device change), so a per-chapter baseline would go stale.

## Finding the live node for a changed output node

Right after `iframeDoc.close()`, walk the parsed output tree and the live tree in lockstep and record a `WeakMap` from each output node to its live node. Deferred scripts have not run yet at that point (the preview defers every parser-blocking script, `deferParserBlockingScripts`), so the two trees have the same shape. If they do not (a parser difference such as `noscript`), patching is off for that document. This checks the parser-equality assumption instead of trusting it, and adds no attribute to the document, so author CSS, the accessibility check and the bridge's element inspection see nothing new.

After a patch, the map is updated for the inserted subtree. A lookup that misses, or finds a node no longer in the document, means a full rewrite.

## The diff

Walk the previous and new output trees together. Two elements match when their tag and attributes are equal and their content is equal (a hash of the serialised subtree); a matching element is left alone. Children of a non-matching element are aligned by content (a two-ended scan, then a longest-common-subsequence pass over the middle), so inserting a paragraph replaces nothing after it. Unmatched new children are inserted before the next mapped sibling; unmatched old ones are removed.

Replacement is by whole element, never smaller than a block (a `p`, `li`, `figure`, `div`, heading or `section` child): a changed `em` replaces its paragraph. Text changed directly in `body`, `main` or a `section` (outside any block) means a full rewrite.

The patch inserts nodes with `importNode` and `replaceWith`, never `innerHTML`: PuzzleScript overrides `Element.prototype.innerHTML` in the preview window, and the window survives rewrites.

## Which content a script enhances

Each extension with a reading-system script declares in `extension.json` the elements its script enhances, as a selector, for example `"enhances": "span.clip[data-src], audio.clip-audio"` for audio-clips. The host patches only when no changed, inserted or removed element matches the selector, contains a match, or sits inside one. Otherwise it does the full rewrite.

This needs no change to the scripts. It also covers coupling between elements: the score player shifts a score by `songOffset`, and reader choices share stores across elements, so an edit inside one enhanced element can change others; touching any enhanced element rewrites the document.

A script on the page that declares no selector disables patching for that page (every patch is a full rewrite), so an unconverted or third-party extension keeps today's behaviour.

## When to fall back to the full rewrite

These cases rewrite the whole document, as today:

- a chapter switch, device or engine switch, the scripts switch, a fixed-layout flip;
- any change in `<head>` other than a stylesheet `href` (see Stylesheets), or in the attributes of `html` or `body`;
- a changed subtree that contains enhanced content (above), or a page with a script that declares nothing;
- a changed subtree that contains `script`: inserted scripts do not reliably run (inserted `style` and `link` elements apply as usual, and every abc2svg SVG carries its own `style`);
- the node-map shape check failed, a lookup missed, or the patch threw (the patch is wrapped and falls back; `renderedContent` is recorded only after either succeeds);
- a body too large to diff (the alignment's cell cap); there is no share-changed threshold, since a large patch is still cheaper than a rewrite and Bricks' tiny `about` page misfired on one in phase 0;
- the paged engine (Print, Proofs): Paged.js lays out the whole document;
- the foliate engine (device previews) in the first version.

This is a stated rule, not a silent fallback: the full rewrite stays the primary path and patching applies only when it is safe.

## Stylesheets

A CSS edit changes the stylesheet's blob URL and leaves the body identical. Then only a `link` `href` differs. Setting `href` in place drops the old sheet before the new one loads (a flash of unstyled content and a scroll jump), so insert a new `link` after the old one and remove the old one on the new one's `load`. Raw engine only.

Limit, as today: a change to a font or image the CSS references does not refresh the stylesheet's blob (CSS blobs carry no snapshot stamp), so it is not picked up by this either.

## Media and state

An element that is not replaced keeps its node, so a playing `audio` keeps playing, a score keeps its controls and a Bricks scene keeps its WebGL context. Removed subtrees go through `pausePreviewMedia` first, for the same reason the full rewrite does it. The score player plays through Web Audio, which `pausePreviewMedia` does not reach, and its `watchForReplacement` poll keys on `documentElement.isConnected`, which never changes under patching; neither matters while enhanced content is never patched.

## Scroll position

With no full rewrite there is nothing to restore: the browser keeps the scroll offset. Content replaced above the viewport can change height; CSS scroll anchoring (`overflow-anchor`) keeps the visible content in place in Chrome and Firefox. Safari has not shipped it as far as we know (to check): there the patch is wrapped in a synchronous anchor measure-and-restore, not the `requestAnimationFrame` restore that drifts today.

## Host features that assume a rewrite

- The `rewrite` content event re-runs the accessibility check and re-instruments the screen-reader preview. A body patch sends `will-rewrite` before and `rewrite` after, so both run as they do for a write; a stylesheet-only patch sends `section-reflow`.
- `setupIframeInteractivity` runs once per written document, keyed on `document.body`; a patch keeps the body, so nothing to redo.
- The render stamp, the write-settle poll and the render check belong to the write path. A patch does not write; the missing-asset check re-runs over inserted nodes only.
- Nodes the host injects (preview style, appearance theme, accessibility highlights, screen-reader marks) are not in the output and have no map entry, so the patch never touches them; a replaced block loses only marks inside it, which the `patch` event's re-check restores.

## Determinism

Patching only helps if unchanged source gives unchanged output.

- abc2svg prefixes SVG ids by block, variant and line (`namespaceSvgIds`), so adding a score renames every later score's ids. Those are enhanced content, so that edit is a full rewrite anyway.
- Bricks embeds a WebGL-rendered still as a PNG data URL (`transformBricks.js`). If that render is not byte-stable, every stage differs on every render; also enhanced content, but it would turn every edit on a Bricks page into a full rewrite. Check in phase 0.
- Djot heading ids and footnote numbers depend on what comes before them: editing a footnote renumbers later references, giving several small replacements.
- A scan of the shipped transforms found no time, random value or counter in their output otherwise.

## Phase 0 results (16 December 2026)

Instrument: `src/lib/preview/patch-plan.ts` (the planner phase 2 will use) and `src/lib/preview/patch-measure.ts`, which in development builds plans a patch for every built-in preview write and logs it (`[hot-reload]` in the console, `window.__seedPatchMeasure`). Measured in a Playwright Chrome against the dev server, on copies of Polyphony Bulletin 39, The Adventures of Sugar Power and hello, world! in Bricks: five characters typed at the end of a prose line one render at a time, deleted again, then a new paragraph added and removed.

- Prose edits: one element replaced per keystroke (the edited paragraph), in a 5–11 KB body; a new paragraph is one insert, its removal one remove. Planning takes 1–2 ms on these chapters, 6 ms on a 162 KB Bricks page.
- Determinism: deleting the typed characters brings back byte-identical output (same hash) in the Bulletin prose chapters, Sugar Power's long chapter and the Bricks model page. The Bricks still (a WebGL-rendered PNG) is byte-stable; a note added under a model inserts one paragraph and leaves `div.bricks` alone.
- abc2svg was not deterministic: its font table (`abc2svg.font_tb`, `font_st`) is global and grows with every render, so the same score's font classes went `f150…` then `f300…`, and every score on a page differed on every render. Fixed in `transformABC.js` by clearing the table at the start of each chapter, with a unit test (same source → same markup, every font class defined in its own SVG). Books get the fix only after removing and re-adding the extension.
- An author's own transform can be non-deterministic: Sugar Power's `transformDom.js` builds wrapped figures' `aria-describedby` ids from `Date.now()` and `Math.random()`, so its figures are replaced on every render. Patching stays correct; such an element just never keeps its node. Worth fixing in that book (a counter), not in the app.
- An edit in a score's ABC re-engraves the whole score (90 elements replaced on the Bulletin's score page): enhanced content, a full rewrite, as designed.
- The "too much changed" share misfires on short pages: an edit to a code listing on a 1 KB page replaced 75% of the body. Drop the share rule, or apply it only above an absolute size; patching a big change still keeps state.
- `style` and `link` are not unsafe to insert (browsers apply both); only `script` is. Changed in the planner, since every abc2svg SVG carries a `style`.
- Not yet measured: the song book (scores with the player, clips, the parallel layout) with the abc2svg fix installed, which needs the extension re-added in a book.

## Phases

- **0. Measure.** On real chapters (Sugar Power, the song book, a Bricks book), log how many elements change between consecutive renders while typing, and whether unchanged source gives byte-identical output (the Bricks still above).
- **1. Stylesheet hot swap.** Small, separately useful. Done 16 December 2026 (`src/lib/preview/stylesheet-swap.ts`, `patchStylesheets` in `PreviewSurface.svelte`): checked in Chrome on Sugar Power, where a `page.css` edit kept the body, the scroll position (600 px) and an injected marker, applied the new colour and retired the old sheet. Firefox and Safari confirmed with phase 2.
- **2. Body patching, raw engine.** The node map, the diff, the `enhances` declarations for the five script extensions (audio-clips, bricks, puzzlescript, reader-choices, score-player), the fall-back rules, tests. This alone meets the goal: prose edits patch, and clips, scores and scenes carry on. Built 16 December 2026: `patch-apply.ts` (node map, apply), `patch-rules.ts` (the declarations, collected with the extension preview heads in `chapter-switch.service.ts`), `patchPreview` in `PreviewSurface.svelte`; print-index declares `""` so its preview-head script does not block patching. Checked in Playwright Chrome: on a Bricks page a note under the model was added, edited and removed with the WebGL canvas and an injected marker kept, and an edit to the model rewrote the page; on a long essay in John, Paul, and George, lengthening and inserting a paragraph above the viewport kept the visible paragraph at the same offset (CSS scroll anchoring) with no rewrite. Confirmed by the author in Firefox and Safari on 17 December 2026, with audio clips and abc2svg scores behaving as described.
- **3. Later, if wanted: patching inside enhanced content.** A cancelable `seed:beforepatch` event (`preventDefault()` asks for the full rewrite) and a `seed:patched` event with the removed and inserted roots, for scripts converted to root-scoped set-up and teardown. Each of the five sets itself up once over the whole document and is not safe to run twice (clip-player caches its `audio` in a closure; score-player's `players` never shrink; bricks3d adds window listeners per stage with no teardown), so this is a refactor per script. The event is preferred over a `MutationObserver` in each script: explicit, and it runs only in the editor. The clip player could become patch-safe without it, by delegating its click and key handling to `document` as reader-choices does and looking up the `audio` each time.
- **4. Later, if wanted.** The foliate engine's scrolled view.

## Testing

The diff is a pure function of two trees and gets unit tests. The live patching needs Playwright in Chrome and Firefox, given the Firefox write quirks recorded for this component; Safari by hand. Acceptance: with a clip playing, edit a paragraph below it; the clip keeps playing and the page does not move. Also: insert a paragraph above the viewport; nothing below it is replaced.

## Found while building phase 2

- A book's own preview-head script blocks patching on every page of that book, by the rule. Sugar Power and Polyphony Bulletin 39 both carry a page-map hook in `SOURCE/preview/head.xml` (`seed.hooks.paginated = …`), which also throws `seed is not defined` in the built-in preview, where `seed` is installed only by the paged engine. Guarding it with `if (window.seed)` fixes the error but not the patching; the book keeps full rewrites unless the rule learns to accept such a script.
- An extension's `enhances` is read from the book's installed copy, so a book patches only after its script extensions are removed and added again.

## Parked (17 December 2026)

- Existing books whose own preview head carries a script (Sugar Power and Polyphony Bulletin 39 have the page-map hook) stay on full rewrites: no worse than before, so the rule is not loosened for them.
- Patching inside enhanced content (phase 3) and the foliate engine (phase 4).
- Sugar Power's own `transformDom.js` makes figure ids from `Date.now()` and `Math.random()`, so its pages never diff as unchanged; a book fix if ever wanted.

## Open questions

- The `enhances` selector per extension: is a selector enough, or does any script enhance content it finds some other way? (Answered for phase 2: a selector, per the architect.)
- The block floor: is replacing at block level fine-grained enough while typing in a long paragraph?
- The threshold for "too much changed".
