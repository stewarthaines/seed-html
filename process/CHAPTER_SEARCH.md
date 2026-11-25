# Chapter search

Status: built on branch `chapter-search` 2026-11-25 (uncommitted at first pass), after an adversarial review of the plan against the code. Workflow agreed in conversation with the user; implementation details are proposals. All open questions settled by the user 2026-11-25.

## What the author gets

A magnifying-glass button in the Write tab's sidebar header, beside the + (Append Item), opens a search row between the header and the chapter list. Typing searches the plain-text source of every chapter in the sidebar and replaces the chapter list with the matches, grouped under a heading per chapter. Clicking a match opens that chapter in the editor with the matched text selected and scrolled to the middle of the textarea. The results stay in the sidebar until the author clears or closes the search, so they can step through hit after hit.

## Agreed workflow

The button toggles the search row. Opening it puts keyboard focus in the field; closing it restores the chapter list and returns focus to the button.

Escape in the field clears the query when there is one (the chapter list returns, the row stays open); Escape in an empty field closes the row. The field's Escape handler stops propagation so no ancestor or global handler also acts. An × button inside the field clears it; we draw our own rather than relying on `type="search"`'s native one, which Firefox does not show.

Cmd+G opens the next hit and Shift+Cmd+G the previous one (Ctrl on Windows and Linux), from anywhere in the app while the search is open with results, including the editor. They cross chapter boundaries, wrap at the ends of the list, and move the list's focused result to match without taking focus from the textarea. While the search is closed the browser keeps its own find-next on those keys. No existing Cmd+G binding in the app (checked 2026-11-25). Decided by the user 2026-11-25.

Down-arrow from the field moves into the results; Up/Down move between matches; Enter or click opens the focused match; Escape from a result returns focus to the field. Chapter headings are not focusable stops.

Scope: the `SOURCE/text/{idref}.txt` source of every spine item that has one, linear and non-linear alike, because every spine item is in the sidebar. The chapter list comes from the spine items' existing `hasSourceFile` flag (`spine.service.ts` `loadSpineItems`), read once when the search opens and again on spine changes, not probed per re-run. Not searched: stylesheets, transform scripts, extension files, chapter metadata sidecars, stored translation editions, media. `nav.txt` is searched only if the nav is itself a spine item shown in the sidebar (the rule is "what the sidebar lists").

Matching is case-insensitive and literal (no regex, no whole-word option), on the raw source text with markup included: searching `_word_` finds the djot emphasis. A phrase broken across a hard line wrap does not match, and straight and curly quotes are distinct characters. The matcher looks for the query's composed and decomposed forms (NFC and NFD), so text pasted from macOS (decomposed) still matches, without normalising the source and shifting offsets.

Results are grouped by chapter in spine order. Each group heading shows the chapter id (ids, not headings) and a pluralised, translated match count ("3 matches"), followed by one row per match in position order. A match row shows about a line of context with the match in a token-styled `<mark>`; context is cut at line breaks and trimmed with an ellipsis. Matches do not overlap: after a hit, the search resumes past its end.

The result list stops at 100 matches; when it stops short, a final line says so.

The query and open state survive switching tabs (Write → Book → Write) for the session, and do not survive a reload. Switching to another book clears the search entirely.

On the 48px collapsed rail the magnifier sits in the header column; clicking it expands the sidebar and opens the search with focus in the field. It must not assume the + is above it: in review mode the + is hidden but search stays.

Read-only imported EPUBs have no chapter sources and no editor, so the search button is not shown for them. This needs its own `canSearch` prop on `WriteSidebar` (false when `isReadOnly`); the existing `readOnly` prop is `isReadOnly || reviewMode`, and review mode keeps search.

## Matching (one module, used twice)

`src/lib/search/chapter-search.ts` holds one matcher used both to build results and to re-check a hit when it is opened. It runs on the original string with `new RegExp(escapeRegExp(query), 'giu')` and `matchAll`, so indices are offsets into the original text. Lowercasing then using `indexOf` is avoided because case folding can change string length (`'İ'.toLowerCase()` is two code units) and shift every later offset.

Line endings: the search normalises `\r\n` and `\r` to `\n` in its copy of each chapter's text before matching, because the browser does the same to `textarea.value`. Without that, offsets from CRLF files (bridge writes, folder sync, imports) land a character early per preceding line.

`nearestMatch(text, query, start)` in the same module returns the hit nearest `start`, with no minimum query length. The preview-click helper `findNearestIndex` in `EditorPane.svelte` is not reused: it returns -1 for needles shorter than three characters, which would break one-letter Georgian searches.

## Opening a match

Clicking a match dispatches the existing `select-spine-item` event with the chapter id plus `{ start, end, query }`. `handleSelectSpineItem` in `App.svelte` stores a fresh `pendingEditorSelection` object for every such event, and sets it to null on every event without a range (ordinary sidebar clicks, Back/Forward replays), as it already does for `pendingPreviewFragment`.

`SpineView` consumes it, not `EditorPane`. `EditorPane`'s `chapterId` prop changes the moment a chapter is selected, while its text arrives at the end of an async, latest-wins load. Consuming in `EditorPane` could select a hit in chapter B's text after the author has already clicked on to chapter C. There are two triggers on one code path. At the end of `performSpineItemLoad`, when the loaded item is `pending.chapterId` and the text pane's file is `SOURCE/text/{pending.chapterId}.txt`, `SpineView` awaits `tick()` and calls a new exported `EditorPane.selectRange(start, end, query)`. When the chapter is already open and no load is in flight, an effect on the pending object's identity does the same. A new object per click means re-clicking the same hit fires again.

`selectRange` turns off the Changes (diff) view for the target pane, if it is on, so the textarea exists, then awaits `tick()`. It re-checks the range against `textarea.value`: if the text at `start..end` no longer matches the query, it uses `nearestMatch` from `start`, or places the cursor at `start` if there is none. Then it calls the existing `selectTextRange`, which focuses the textarea, selects, and centres using `measureOffsetY`. That native selection is the "highlight"; there is no overlay layer. The programmatic selection fires the textarea's `onselect`, which updates `textareaSelection`; the build checks its consumer tolerates that.

Pane choice: the selection goes to whichever pane shows the chapter's plain text (`textContentPane`). If neither does, pane 1 switches to the plain text through the normal file-select path, so the choice is saved for the book like any pane change (decided by the user 2026-11-25: sticky).

History: each cross-chapter hit pushes a history entry, as sidebar clicks do, so Back walks the chapters visited. Same-chapter hits push nothing.

The preview is not scrolled to the match in this phase.

## Freshness

Search reads chapter text from storage only, never from the editor's in-memory buffer. The editor's stores are local to `SpineView` and destroyed on unmount, and typing emits no event a sidebar store could hear. Editor saves are debounced 300 ms and flushed on chapter switch, and the click-time re-check covers that gap.

The search store keeps a per-path text cache and re-runs (debounced about 200 ms) when any of these happen. The editor's save callback (`onSaved` in `SpineView`) dispatches a new path-changed event, because `seed:source-files-changed` does not fire for editor saves. `seed:source-files-changed` itself covers bridge writes, swaps and imports. Spine changes (chapter added, removed, renamed, reordered) invalidate cached paths the same way `SpineView` cancels stores for moved paths. Only changed paths are re-read; the first query reads all chapters in parallel. A generation counter discards results from reads that a newer run or a book switch has overtaken.

## Where the code goes

`src/lib/search/chapter-search.ts`: the matcher, `nearestMatch`, and `searchChapters(chapters, query, limit)` returning groups of `{ id, matches: { start, end, before, match, after }[] }` and a `truncated` flag. Unit tests cover case folding, U+0130, non-overlap, CRLF, NFC versus NFD, context cut at line breaks, the 100 cap across groups, empty and whitespace-only queries, non-BMP characters, and `nearestMatch` with one-character queries.

`src/lib/search/chapter-search-store.svelte.ts`: session-scoped `$state` with `open`, `query`, `results`, the focused result, the cache and the generation counter, keyed on `workspace.id` and reset when it changes. The focused result is tracked as `{ chapterId, ordinal }` and clamped after a re-run, not as a flat index, so a re-run does not move focus to a different hit.

`WriteSidebar.svelte`: the magnifier button (Phosphor `MagnifyingGlass`), the `canSearch` prop, the search row, and a choice between rendering `children` (the chapter list) and the results.

`src/lib/components/search/ChapterSearchResults.svelte`: a plain list of buttons under real group headings. A `listbox` is not used, because it implies selection semantics and flattens the `<mark>` inside options. The `{#each}` is keyed stably so a re-run keeps the focused button. Each context row has `dir="auto"`, with the ellipsis and `<mark>` inside it, because the book's language is not the UI's. A polite live region announces the match count, "No matches." or the cut-short notice. The `aside`'s accessible name stays as the sidebar label; the results list gets its own label.

`App.svelte`: `pendingEditorSelection` beside `pendingPreviewFragment`, set and cleared in `handleSelectSpineItem`, passed to `SpineView`.

`SpineView.svelte`: the two consume triggers; the `onSaved` path-changed event.

`EditorPane.svelte`: exported `selectRange`.

## Copy (translated in every shipping catalog)

Button label and title, and field placeholder: "Search", for reflowable and fixed-layout books alike (decided by the user 2026-11-25). Clear button label: "Clear search". No matches: "No matches." Cut short: "Showing the first 100 matches." Group count: "1 match" / "{count} matches" (the app has no plural machinery; the visible heading shows a bare "[ n ]" like the Chapters heading). Results list label: "Search results".

## Out of scope for this phase

Replace. Regex and whole-word options. Searching rendered XHTML rather than source. Matching across hard line wraps or across quote styles. Persisting the query across reloads. A highlight layer behind the textarea. Scrolling the preview to the match. The phone layout, which shows `ChapterStrip` rather than the sidebar: no search there for now.

## Done when

`npm run validate` passes; the unit tests above exist; a Storybook story shows the sidebar with results (grouped, truncated, empty, RTL book text); keyboard-only use works end to end in Chrome and Firefox and in an RTL UI locale; a changelog line: "Search the text of every chapter from the Write sidebar."
