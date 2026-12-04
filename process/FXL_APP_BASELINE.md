# Fixed-layout EPUB apps: what a book can count on

Draft, 2026-12-04. What a fixed-layout EPUB's scripts can rely on across the reading systems tested so far, measured with the FXL probe (`~/Projects/2026_fxl-probe`, probe 0.3–0.4). Method, raw findings and history are in `process/FXL_PROBE.md`; Apple Books detail is in `process/APPLE_BOOKS_BEHAVIOUR.md`.

## Readers tested

- Apple Books on an iPad mini, iPadOS 18.7, Books reporting iBooks 12.5, portrait and landscape.
- Apple Books on an iPhone (375×667), iOS 16.7.16, Books reporting iBooks 9.4.
- Apple Books on a Mac, macOS 13, Books 5.2.
- Lis-a on a Lenovo TB305XU tablet, Android 15, WebView Chrome 158. Readium-based but not the stock Kotlin toolkit: it serves pages from `https://readium/publication/<id>/` inside `fxl-spread-one.html`, an asset of Readium's Swift toolkit, where stock Kotlin serves `https://readium_package/` with no spread page.

All in fixed layout (`rendition:layout pre-paginated`), 600×800 pages. One device per reader; treat each line as "seen on", not "guaranteed on".

## The portable baseline

These held in every reader tested. A book that keeps to them should run in all of them.

**Start from a classic script; load modules with `import()`.** `<script type="module">` never runs in an XHTML content document, in Books or in Chromium (Lis-a), whether written in the page or inserted by a script in Books. A classic script calling `import('./main.js')` loads a whole module graph, static imports and top-level await included. Use relative specifiers: import maps fail in Books.

**Read the book's own files with `fetch` or XHR, and check the content, not the status.** Books answers with status 0 and `ok` false but the full, correct bytes; Lis-a answers 200 with content types. A missing file rejects in both.

**Images reach scripts as real pixels.** An image element draws correctly to a 2D canvas and to a WebGL texture, and `fetch` returns a PNG's real bytes, in fixed layout in every reader (the blank placeholder images seen earlier came from reflowable books). `data:` URLs work everywhere.

**Do not depend on Blob URLs.** Blob URLs and `createImageBitmap(Blob)` fail in Books (all devices) and work in Lis-a. Decode through `data:` URLs or image elements.

**Use `WebAssembly.instantiate`, not `instantiateStreaming`.** Books' responses carry no MIME type, so streaming compilation refuses them.

**Workers run**, classic and module, from book files.

**Keep state in IndexedDB.** It worked and persisted in every reader. localStorage works in Books but is off in Lis-a; sessionStorage works in both but lasts a session. Nothing promises that stored state survives low storage (`persist()` returns false in every reader tested), and in Books a deleted and re-imported book starts empty.

**Claim interactive areas by cancelling touch events.** `preventDefault` on `touchstart`, `touchmove` and `touchend` (capture phase, non-passive, on the element) keeps a drag on the page in every reader. Cancelling `pointerdown` and `touch-action: none` do not: the reader still turns the page. Use Pointer Events for the movement itself.

**Act on `pointerup`, not `click`.** Apple Pencil taps send no `click`; quick finger taps and fast double clicks lose their click to the reader's double-tap zoom; on the iPhone a plain button's tap never reaches the page at all. A button with its touch events cancelled that acts on `pointerup` worked everywhere, and media started from it played. Keep `click` for the keyboard.

**Expect to run before you are seen, and alongside neighbours.** Readers load pages ahead of the reader (Books, Lis-a) and run both halves of a landscape spread at once (Books). Size from the declared viewport and measure again on `pageshow` and `resize`; keep set-up cheap; pages of one book can talk over BroadcastChannel.

**No `navigator.epubReadingSystem` to rely on.** Books provides it; Lis-a does not.

## Where the readers differ

|                                                        | Books, iOS                                                                       | Books, macOS                              | Lis-a, Android                              |
| ------------------------------------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------- |
| Engine (approx. Baseline)                              | 2025 on iPadOS 18.7; 2023 on iOS 16.7                                            | 2023 (macOS 13)                           | 2025 (Chrome 158)                           |
| Origin                                                 | `ibooksimg://<hash>`, follows the book's iCloud copy                             | same                                      | `https://readium`, pages in an iframe       |
| Module tags / inserted modules / import maps           | no / no / no                                                                     | no / no / no                              | no / yes / yes                              |
| Book file fetch                                        | status 0, no type                                                                | status 0, no type                         | 200, typed                                  |
| Blob URLs, `createImageBitmap`, `instantiateStreaming` | no                                                                               | no                                        | yes                                         |
| localStorage / IndexedDB / OPFS                        | yes / yes / no                                                                   | yes / yes / not tested                    | no / yes / yes                              |
| Cookies, Cache API                                     | no                                                                               | no                                        | yes                                         |
| Network                                                | none                                                                             | none                                      | open                                        |
| Frame rate                                             | 30                                                                               | 60                                        | 60                                          |
| Reader takes a gesture                                 | silently (no `pointercancel`)                                                    | not tested                                | with `pointercancel`                        |
| Plain button taps                                      | iPad: reach the page, clicks lost on quick repeats; iPhone: never reach the page | clicks lost on fast repeats               | all clicks arrive                           |
| Keyboard                                               | on-screen keyboard not tested                                                    | none reaches the page (arrows turn pages) | typing works; keys arrive as "Unidentified" |
| Range input                                            | not tested                                                                       | disabled                                  | not tested                                  |
| Audio after a tap                                      | inside and 1 s after                                                             | not tested                                | inside and 1 s after                        |
| `epubReadingSystem`                                    | yes                                                                              | yes                                       | no                                          |
| Missing                                                | service workers, `vibrate`, camera/mic, fullscreen                               | the same, and `speechSynthesis`           | SharedWorker, `speechSynthesis`, fullscreen |

## What this means for the platform

The engines are close: roughly Baseline 2023 to 2025, following the OS version. What decides what a book can do is each reader's policy (origin, storage, network, who owns a gesture), and on that axis Books is strict and Lis-a open. A portable book targets the intersection: a classic loader into modules, IndexedDB, fetch with content checks, claimed touch areas acting on `pointerup`, no network, no keyboard.

The policies look stable across devices and OS versions within one reader (iPad, iPhone and Mac Books agree on every policy question), so a short compatibility table per reader, revisited when a reader updates, is a workable way to describe the platform.

## Where Readium is heading

Research of 2026-12-04 (Readium's sites, blog, and the kotlin-, swift- and ts-toolkit code and issues; claims about Lis-a's serving and Kotlin's settings checked against the cloned code). Scripted EPUB is tolerated, not targeted: the stated priorities are layout, fixed layout, accessibility, audio, content protection and the new Compose and Swift 6 navigators, and no roadmap item, post or talk treats EPUB as an application platform.

The script-facing behaviour seen in Lis-a falls out of defaults rather than policy. The Kotlin toolkit never sets the WebView's `domStorageEnabled`, whose default is off, which matches Lis-a's missing localStorage while IndexedDB, cookies and OPFS work; it never blocks network loads either. `navigator.epubReadingSystem` has been an open issue in both mobile toolkits since 2019 (kotlin-toolkit #222, swift-toolkit #171), with the epubtest.org reading-system-object tests failing; the TypeScript toolkit (Thorium Web) implements it. Origins: the mobile toolkits give every book one shared origin (swift-toolkit #184, open since 2018); Swift 3.8.0 (March 2026) moved to `readium://<random UUID>/` per opening, which makes storage effectively per-open. The 2018 issue on scripting security and storage (architecture #64) was never resolved.

If policy arrives it will likely come from the web toolkit first and be restrictive: ts-toolkit #120 (2025, open) proposes blocking remote resources by default, with scripting modes from Permissive to Disabled keyed on the manifest's `contains: js`; ts-toolkit #112 asks for an interactive mode that turns off tap zones for scripted publications. Kotlin work is thin until mid-2027 by the maintainer's own estimate (kotlin-toolkit #830). Inference: expect Readium-based apps' script behaviour to drift with serving changes, unannounced, and expect each app (Lis-a, Cantook) to differ through its own integration; the probe is the way to keep track.

## Not yet tested

- Typing with the on-screen keyboard in Books on iOS; range inputs on iOS and Lis-a.
- Storage persistence over app restarts and updates (one later visit in Books kept its state).
- Low Power Mode as the cause of Books' 30 frames per second.
- Thumbnail timing and preloading measured directly rather than inferred from save times.
- Other Android readers, Thorium, Kobo, Google Play Books.
- Per-page `rendition` overrides, orientation lock, other viewport sizes.
