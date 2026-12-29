# Closing the script exposure

Status: plan for the author's review, 2026-12-26. Reviewed by Fable the same day and revised. Phase 1 merged 2026-12-27. Phases 2 and 3 built on the `book-script-consent` branch 2026-12-27; phase 4 is not. Written against `c7d00e2` (0.38.0). This is step 1 of `BOOK_INVITES.md`, which asks for its own plan and release before invites.

## The problem

A book's scripts run with the app's own origin. Any of them can read the storage sign-ins and keys kept in this browser, read and change every other book, and send what they find anywhere. This applies today to any EPUB that came from someone else. Invites would make receiving someone's scripts routine and put a token in every invited browser.

`BOOK_INVITES.md` names the transform frame and says the preview was not examined. Reading the code for this plan shows the preview is the same hole, and that closing only the transform frame would not help: a fenced transform can write a `<script>` into the chapter, and the preview then runs it with the app's origin.

## Where book code runs today

| Place                                                                                                    | What runs                                                                                      | Origin                                  | Asks first?                                       |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------- |
| Transform frame (`transform-engine.ts`, `editor.js`)                                                     | transforms, generators, extension libraries                                                    | app's; no `sandbox`                     | no                                                |
| JavaScript check while editing (`javascript-validator.ts`, called by `EditorPane.svelte` on every input) | the script being edited, in the app page itself                                                | app's                                   | no                                                |
| Built-in, reader-engine and paged previews (`PreviewSurface.svelte`)                                     | chapter scripts, `preview/head.xml`, extension preview heads                                   | app's; the app reads the frame directly | only a book with no `SOURCE/`, and not completely |
| Contents preview (`ContentPreview.svelte`, `srcdoc`)                                                     | scripts in the navigation document                                                             | app's                                   | no                                                |
| PDF window and the accessible PDF's frame (`pdf-export.ts`, `accessible-pdf.ts`)                         | chapter scripts                                                                                | app's                                   | no                                                |
| Served book files (`/__book/…`)                                                                          | a stored XHTML or SVG file opened as a document, such as in a chapter's `<iframe>`             | app's                                   | no                                                |
| Files the app turns into `blob:` addresses (`blob-url-manager.ts`)                                       | an HTML, XHTML or SVG file of the book shown by `<object>` or `<embed>`, or opened from a link | app's                                   | no; today's switch misses these                   |
| READ.html on the same site                                                                               | book scripts, after its own per-book consent                                                   | app's                                   | yes                                               |

Checked and not a problem: `OPFPreview.svelte` and the place-maps plugin both use `{@html}`, with escaped text. `TransformExecutor` runs in the app page, but only on the app's bundled transform.

The transform frame also lives for the whole session and is shared between books. A script from one book can stay behind in it and see the next book's text, and a transform that timed out can still ask for files once another book's run has set the file-access context.

## What was tested

Headless Chromium 136, Firefox 137 and WebKit 18.4, over `http://localhost`, with throwaway scripts. The app itself was not run.

**The transform frame**, using the real `editor.js` with one change (library text passed in, blob URL made inside), `sandbox="allow-scripts"` and a Content Security Policy that allows no network:

- localStorage, IndexedDB, the parent page and `fetch` to the site were all refused in the three engines. All four were open without the sandbox. OPFS was refused too; WebKit's headless build could not open OPFS even without the sandbox, so that one needs checking in Safari.
- The declared libraries of all 19 extensions that have them loaded without error. That shows loading, not that each transform gives the same output.
- Mermaid, KaTeX and highlight.js gave identical output with and without the sandbox. Element measurement, `data:` images and timers worked.
- `requestAnimationFrame` never fires in the sandboxed frame in Chromium, because the frame is off screen. No bundled transform file calls it by name; a library might.
- A blob URL and `srcdoc` behaved the same as the frame's source.

Timed in the three engines (medians, a 400-paragraph chapter): the fenced frame costs nothing measurable per render or library load. A new frame for each book adds 20 to 30 ms when a book opens; the libraries already reload then.

**The preview**, a same-origin frame written with `document.write`, as the app does, with `<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-…'">` first in the head:

- In all three engines it blocked inline scripts, event-handler attributes, `javascript:` links and scripts in a nested `srcdoc` frame. Scripts carrying the nonce ran, including one the parent page added later, as the app does for axe.
- The policy outlives `document.open()`: a later write with no policy was still held. So the nonce must stay the same for the life of a frame, and allowing scripts needs a new frame.

Fable's tests, rerun here with the same results in the three engines:

- With no policy, a book file shown through a `blob:` address ran its script with the app's origin, so today's switch for books with no `SOURCE/` can be got round. Under the nonce policy Chromium and Firefox blocked these; WebKit still ran them.
- A sandboxed transform frame can send itself to another site. The page there received the next chapter's text, and the result it sent back passed the engine's check.
- A nonce in a `<meta>` policy can be read by the book's CSS and by script. With the policy in the header of the frame's first page, it can't.

Fable also ran, and this plan relies on without a rerun: axe, the screen reader and Paged.js work under the nonce policy; a script PuzzleScript adds at runtime, and `new Function`, are blocked by it.

Not tested: iPad and iPhone, `file://`, the policy under Paged.js or the reader engine, real Safari, and the PDF window. The policy was not tried inside the app.

## The approach

Two different treatments, because the two places need different things.

**Transforms are fenced, and always run.** They need text in, text out and `ctx`. An origin of their own costs them nothing they should have, so there is no question to ask.

**Preview scripts are held until allowed, for a book that came from elsewhere.** The preview cannot simply be sandboxed. The app reads into that frame for click-to-source, hot reload, the accessibility and screen reader checks, scroll position and paging, and `PREVIEW_SERVED_BOOK.md` records that the service worker cannot serve a frame with an opaque origin. So the app's own scripts and known extension scripts run, and anything else waits for the author.

This is a question, not a fence. **Once someone allows a book's scripts, those scripts can reach everything the first section describes.** The full fence is a second origin for previews, which `PREVIEW_SERVED_BOOK.md` confirmed works and left for later. It would mean rebuilding every feature that reads into the frame, and arranging a second origin for `npx seed-html` and the dev server. Decided: the question now. The second origin is worth reopening if people sharing books turn out to need custom scripts often.

## Phase 1: fence the transforms

1. Give the frame `sandbox="allow-scripts"` and the tested policy: no network, no remote files; inline code, `eval`, and `blob:` and `data:` resources allowed.
2. `loadExtensionScripts` passes library text. The frame makes and revokes its own blob URLs.
3. The engine and the frame talk over a `MessageChannel` port handed over at the start, so a page the frame navigates to has no way to answer. A second `load` on the frame discards it and makes a new one.
4. A new frame for each book. `setWorkspaceExtensions` replaces the frame when the workspace changes, rejects what was pending, and resets `lastScriptsSent`. The engine refuses to run a transform for a workspace other than the frame's. Installing an extension and packaging both call it for a book that may not be the open one, so those paths need care.
5. The JavaScript check while editing parses only (`new Function`, never called), as `validateJavaScriptSyntax` in `SpineView.svelte` does. What is lost is a reference error shown before the save; the preview reports the same error when the transform runs.
6. Remove the list of dangerous names in `createSafeExecutionEnvironment`, which removes nothing.
7. Correct what the docs claim: `TRANSFORM_CONTEXT.md`, `transform-broker.ts`, `transform-executor.ts`, both transform `API.md` files, and the lines in `docs/EXTENSIONS.md`, `docs/AGENT_AUTHORING.md` and `docs/COMPARISON.md` that already promise no storage or network.

A book whose own transform fetches from the network stops working. The docs already say it can't, and `ctx` is the way to reach files.

**Built 2026-12-26.** A run names its book, and the engine puts the right frame, libraries and scripts in place first, instead of refusing a mismatch. A frame that stops answering is replaced too. The harness supplies `requestAnimationFrame` from a timer. Compared with `main` in Chromium, Firefox and WebKit, 77 outputs were identical once Mermaid's random numbers were fixed: every extension's transforms and generators, and 21 kinds of Mermaid diagram.

**Ways out closed 2026-12-29.** Tested in the built app, a transform could send its own book's text out on every render, by sending its frame to another address (replacing the frame did not stop the next run) and by WebRTC, which no policy covers. An outer frame whose policy has `frame-src 'none'` now holds the script's frame, which stops it leaving. `editor.js` deletes WebRTC before book code arrives, and `script-src` names the engine's two scripts by hash instead of `'unsafe-inline'`, so a frame a script makes cannot bring it back. One way stays open: WebKit's `preconnect` hint sends a server name the script made up, so in Safari a hostile transform could leak its own book's text in pieces. Whether Firefox and WebKit look up names for `dns-prefetch` was not settled. Other books and keys stay out of reach.

Ships alone. It closes one route and does not make a stranger's book safe, so the changelog must not say that it does.

## Phase 2: one policy for every render

A single module decides, for a book and a rendered document, what may run, and adds the policy. It replaces `stripScripts`. Every path in the table goes through it: the three previews, the contents preview, the PDF window and the accessible PDF's frame.

- **Open:** no policy; everything runs, as now.
- **Held:** the policy goes in, and the nonce goes on the app's own scripts (Paged.js, the reader engine, the `window.seed` bridge, axe, the screen reader) and on scripts it recognises.

The held policy stays strict. It never gains `'unsafe-eval'`, `'strict-dynamic'` or `'unsafe-inline'`, and `object-src` is `'none'`. That is also what stops a recognised script being used to run something hostile the book supplies.

Rules that keep it sound:

- **No `blob:` address for a file that can carry script** (HTML, XHTML, SVG, XML) in a held render, when it is for a link, `<object>`, `<embed>` or `<iframe>`. The policy alone does not stop these in WebKit. SVG in an `<img>` is unaffected.
- **Every `nonce` attribute in the book's markup is removed** before the app adds its own. `preview/head.xml` and the extension heads are parsed, not spliced in as text.
- **A new frame and a new nonce** for each book, after each update, and when the author allows scripts.
- **Over HTTP the policy comes as a header** on the frame's first page (`/__book/_/frame.html`), where the book can't read the nonce. `file://` and the PDF window use `<meta>`.

For a held book, the served route answers stored files with a `script-src 'none'` header, so a chapter cannot frame one of the book's own pages to get round the policy. The worker adds that header unless the page's reply says the book is open, so an old tab or a missing answer is treated as held; and the page does not hand such files to a worker too old to do this. The reader-engine preview's prepared chapter carries the nonce policy instead.

In this phase of the branch only books with no `SOURCE/` are held, by the switch they already have, so behaviour stays the same while the mechanism is proved in all the engines. Phases 2 and 3 are one branch and one release.

## Phase 3: books that came from elsewhere

**Which books.** Each book has a record in this browser: open or held. The records are kept in the same storage as the books, outside any book's own files. They are not in localStorage, which can be cleared while the books remain. A book made here is open. A book that arrives by file, link, Get it or Update is held, and the record is written before anything renders. A book with no record is held, so a missed path fails safe. Books already in the browser when this ships are marked open once, and that this has been done is kept beside the records: the app cannot tell where they came from, and holding them all would teach people to click through.

**What is recognised.** A script whose hash matches a file in the app's own extension catalog runs without asking, so a book using only the app's extensions shows no question. The catalog manifest gains those hashes, in both of its builders, for every released version of each script and not only the current one; otherwise each release that touched an extension would make books carrying the older copy ask. PuzzleScript is the exception: its engine is a file in the book, run at runtime, so a PuzzleScript book always asks.

**The question.** A held render has something to ask about when its markup carries scripts or handlers the app does not recognise, or when the browser reports a blocked script (`securitypolicyviolation`), which catches those made at runtime. The present `hasScripts` test matches ordinary prose and goes. A line above the preview then says: "This book has scripts that are new to this browser. They could read your other books and storage sign-ins." with **Run scripts**. The wording does not say "from someone else", because an author moving their own book between browsers sees it too. Allowing opens the book in this browser. The current banner for books with no `SOURCE/` uses the same line.

**After an Update.** An update returns the book to held. While a book is open, the hash of each script that runs is remembered for that book, and those are recognised afterwards. So an update that changes only the text asks nothing, and one that brings a new script asks again. Only chapters previewed while the book was open are remembered, so a script in a chapter never opened here can still ask. Without this, everyone sharing a book with one custom script would be asked at every update and would stop reading the question.

Event-handler attributes can't carry a nonce, so a held book with any always asks.

**Printing a held book** produces the PDF without the held scripts, and the Share view says so.

An extension added from a `.js` file in Settings is the author's own choice, and does not change the book's record.

An EPUB packaged with the editor inside it opens as its own file, with no destinations or sign-ins. Its book is treated as made here.

### As built, 2026-12-27 (phases 2 and 3)

Where it differs from the plan above, or adds to it:

- The hashes of released extension scripts are built into the app (`src/lib/preview/known-scripts.json`), not served in the catalog, so the `file://` build knows them too. They cover every version in git's history, since some deploys were never tagged. `npm run build:known-scripts` adds a changed script, and a unit test fails without it.
- The service worker chooses the nonce and puts it on the frame's empty first page for the app to read. A worker from before this sends a plain page, and the policy then goes in the document.
- The policy is tracked by document, not by frame. A chapter can use `<meta http-equiv="refresh">` to send its frame to a page with no policy, and the preview's self-repair would have written the chapter in there without one.
- `<noscript>` is removed from a held document. The app's parser reads its contents as elements and the frame reads them as text, which could move a nonce onto a script of the book's. As a second guard the document is read back, and if a nonce has moved, nothing gets one.
- Books with no `SOURCE/` keep the answer their own switch had when the records are first made: held, unless the author had turned scripts on. The rule that books already here stay open would have loosened them.
- Allowing a book's scripts can't be undone for that book, except by an update or a fresh import.

**Checked** with a hostile book in the built app (`npm run check:held-book`), over HTTP in Chromium, Firefox and WebKit and from disk in Chromium: nothing reached a planted key in the built-in, reader-engine, device or print previews or the PDF window until Run scripts was chosen, and the scripts ran after that. A Bricks book ran its scenes unasked, and the accessibility check and screen reader worked on it while held. Not yet checked: real Safari, iPad, and an update from a destination end to end.

## Phase 4: READ.html

READ.html is on the same site as the editor, so a script allowed there reaches the same keys. Its consent is given once per book, and an update keeps it (`updates.ts` copies the old answer to the new copy; a trusted catalog answers yes for every book). A co-editor's changed script would therefore run with no question, which is exactly what invites must not allow.

An update that changes the book's scripts must ask again, and the prompt must say what an allowed script can reach on a site shared with the editor. What a trusted catalog should mean there is for that repo's plan. It is a READ.html release, vendored here. It does not wait for phases 2 and 3, but **invites wait for it**.

## Phase 5: check and record

- Tests: the frame has the sandbox and policy; storage, parent and network are refused from a transform (in a real browser, beside `test:storage`); a new frame per book; the check while editing never runs the script; every render path adds the policy to a held book; no record means held; an update returns a book to held; a remembered script runs and a changed one asks.
- A hostile test book, kept in the repo: a transform, a generator, a library, a chapter script, a handler, a `javascript:` link, a nested frame, an SVG in `<object>`, a link to an XHTML file, a served XHTML file, a stolen nonce, a transform that navigates its frame, a script in the contents and one in `head.xml`, each trying to read a planted key. None may get it before the question is answered, in any preview or PDF.
- Output compared before and after across the sample books, for every extension with a transform. Every Mermaid diagram type is among them, since its library uses `requestAnimationFrame`, which Chromium does not run in the fenced frame.
- Preview render time before and after phase 2, for an open and a held book.
- By hand: Chrome, Firefox, real Safari and iPad (WebKit is where the policy alone was not enough), the `file://` build and `npx seed-html`.
- DECISIONS entries: transforms are fenced; preview scripts are asked about, not fenced; the second origin is declined for now. The plugins entry's "extensions sandbox" becomes true.
- `npm run validate` before each merge.

## Not in scope

- The two exchange fixes in `BOOK_INVITES.md` ("Get it" not recording the got, and a newer copy under a new filename). They are not about scripts and stay as its step 3.
- What a hostile book can do without scripts, such as load a remote image.

## Order

1. Phase 1, its own release.
2. Phases 2 and 3, one branch and one release.
3. Phase 4, a READ.html release, at any point.
4. Phase 5's checks run with each release; the hostile book is finished before invites start.

## Decided by the author, 2026-12-26

1. A question is enough for shared books for now. The second origin is not built before invites.
2. Books already in the browser when this ships stay open, and run their scripts without asking.
