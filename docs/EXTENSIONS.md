# Writing extensions

An extension adds a kind of content to SEED.html books: a converter, a block renderer, a player, a typesetting refinement. This page covers an extension as a whole: what it is made of, where each part runs, and how a script in the book should name the book's files so it works in every place a chapter is shown. The transform side has its own contract in `src/lib/transform/TRANSFORM_CONTEXT.md`; read that before writing a transform.

## Where an extension lives, and how it reaches a book

- The source is `extensions/<id>/`, with an `extension.json` and the files it names. The catalog the app offers (`extensions/manifest.json`) is built from these by two code paths that must agree: `scripts/generate-extensions-manifest.js` for builds, and the `/extensions/manifest.json` middleware in `vite.config.ts` for the dev server. A change to what `extension.json` may contain goes in both.
- Installing an extension copies it into the book: its transforms and `files[]` into `SOURCE/extensions/<id>/`, its `assets[]` into `OEBPS/` as manifest items. The book then carries its own copy. Changing `extensions/<id>/` in this repo does not change any book: in a development build or on the staging site, the author clicks **Update** beside the extension in Settings, Format; elsewhere, they refresh the app, then remove and re-add it. Update replaces the book's copy, including edits made to it there, deletes files the extension no longer declares, keeps the transform order and renders every chapter again. Until then the preview runs the old code, so do not measure a book as if it ran the new version.

## extension.json

The fields the manifest generator reads (`scripts/generate-extensions-manifest.js` is authoritative):

- `id`, `name`, `description`: required identity; `description` is in-app copy (one short sentence on what the author gains, translated like any UI string).
- `url`, `license` (a license file in the folder), `licenseName`: provenance. Third-party code ships its license.
- `category`: where the catalog lists it. In use: `chapter-content`, `code-blocks`, `typesetting`, `accessibility`.
- `scripts[]`: libraries loaded as globals into the transform iframe before the transforms run (`katex`, `abc2svg`, `jsyaml`). A bare filename or `{ file, license }`. Not shipped in the book.
- `textTransforms[]`, `domTransforms[]`: the transform scripts (contract in `TRANSFORM_CONTEXT.md`). DOM transforms need a `stage`, one of the ordered stages in `src/lib/extensions/stages.js` (`parse`, `blocks`, `structure`, `annotate`, `derive`, `language`, `highlight`, `layout`); a missing or unknown stage fails the build. Installing places the transforms by stage, so the pipeline order follows from what each transform does, not from install order.
- `generators[]`: on-demand source producers, `{ id, name, script, options?, target?, license?, description? }`, each script exporting `generateText(ctx, options)`. `target` is the manifest href of a stylesheet (`Styles/theme.css`): the generator is then offered when that stylesheet is open, and what it returns replaces the whole file. The generator never creates the file, so an extension ships it in `assets[]`.
- `assets[]`: files shipped inside the book, `{ file, target, media, license? }`, `target` relative to `OEBPS/` (`Scripts/x.js`, `Styles/x.css`, `Images/x.svg`). Reading-system scripts, stylesheets, icon files and fonts go here. A transform reads one back with `ctx.readManifestText(target)`.
- `files[]`: data the transform reads at render time and the reader never needs (a schema, a lookup table), copied to `SOURCE/extensions/<id>/` and never packaged.
- `editors[]`: visual editors for the extension's own code blocks, `{ id, name, block, scripts, styles?, api }`; see "An editor for your code block" below. List their files in `files[]` too, so that they reach the book. Read from the book's installed copy, not by the manifest generator.
- `chapter`, `templates`: an optional sample chapter for new projects, and per-format insertion templates (`image`, `video`, `audioClip`).
- `enhances`: for an extension whose reading-system scripts or preview head act on the chapter, a CSS selector for every element those scripts find in the document, including ones they only read (score-player reads the chapter's `h1`); `""` when they act on none. Read from the book's installed copy, not by the manifest generator. While the author types, the preview patches changes outside these elements in place, so the page keeps its scroll position and anything playing; a change that touches them, or any page carrying a script from an extension that declares nothing, is rewritten in full (`process/PREVIEW_HOT_RELOAD.md`).

An extension needs `id`, `name`, and at least one of scripts, transforms, generators or assets.

## Where the code runs

1. **Transforms** run at render time in SEED.html, sandboxed in an iframe with no storage, and with the network blocked as far as browsers allow (in Safari a hostile transform could still leak its own book's text); file access goes through `ctx` (`TRANSFORM_CONTEXT.md`). They write the chapter's final markup. Whatever a reading-system script needs to know about the book (its identifier, where a file is, which chapter holds settings) is worked out here and written into the markup as attributes, because the script cannot work it out in the reader. The same source must give the same markup on every render: no times, random values or counters that outlive one chapter, or the preview sees a change where there is none.
2. **Reading-system scripts** are `assets[]` the chapter links, and run wherever the book is read: SEED.html's preview, READ.html, Apple Books, Thorium and other EPUB reading systems. The rules in `docs/AGENT_AUTHORING.md` ("Reading-system JavaScript") apply: the chapter reads correctly with scripting off, controls are added by the script, features are detected, never assumed. Write classic scripts in ES2017-era syntax: Apple Books runs no module scripts. Key any saved state by the book's identifier, which the transform writes from `ctx.identifier` (score-player names an IndexedDB database for it, reader-choices a `localStorage` key), never by the page's path or origin alone: READ.html serves many books from one origin.
3. **Editors** run in a fenced frame of their own while the author has one open. They get one code block and the book's pictures, and no `ctx`.
4. **Generators** run on demand in the transform iframe and write source text, or the whole of one stylesheet.

## An editor for your code block

An extension whose text is hard to write by hand can bring a visual editor for it. The author chooses **Edit** (or **New**, in a chapter without such a block) and it takes the text pane's place, with the preview still beside it. It stays open from chapter to chapter until they choose Done. `extensions/picklets/editor.js` is the worked example, and `src/lib/extensions/test/fixtures/one-layer/editor.js` the smallest one that works. `extensions/scintillascope/editor.js` is a second: it draws with the script the book's pages draw with, changes the block through `write.js`, one line at a time, and tests that in `src/lib/transform/test/scintillascope-editor.test.ts`.

```json
"files": ["editor.js", "editor.css"],
"editors": [
  { "id": "picklet", "name": "Picklet", "block": "picklet", "scripts": ["picklet-notation.js", "editor.js"], "styles": ["editor.css"], "api": 1 }
]
```

`block` is the label of the code block, fenced with backticks or tildes and not indented. The scripts load in order as classic scripts, into an empty page with the styles; then the app calls the `startEditor(port)` they define. Everything else goes over that `MessagePort`.

From the app:

- `{ type: 'open', page, text, size, images, dark, colors }`: show this. `page` is a number, new each time; `text` is the block without its fences; `size` is the fixed-layout page, `{ width, height }`, or null; `images` lists the book's pictures as `{ href, mediaType }`; `colors` has `background`, `panel`, `text`, `quietText`, `border`, `accent` and `focus`, as CSS colours. It comes for every chapter, and again when the text changes some other way, or when the pictures or the theme do.
- `{ type: 'image', href, mediaType, bytes }`: a picture that was asked for, as an `ArrayBuffer`.

From the editor:

- `{ type: 'ready' }`: it can take messages. Without this within ten seconds the author gets the text back.
- `{ type: 'change', page, text }`: the block's new text, after each finished change. The app saves and renders it as if it were typed. Don't hold changes back until Done: the author may go to another chapter at any time.
- `{ type: 'want-image', href }`: a picture from the list.
- `{ type: 'unreadable', page, line }`: the text has a line, counted from 1, that it can't follow. The author gets the text back with that line named. Never guess and overwrite it.
- `{ type: 'done' }`: the author chose Done. The app turns everything done to the open chapter into one step of undo. Undo before that is the editor's own work.

The rules:

- Only the block can change. Text that would close it early is refused, and the page is sent again.
- Write again only the lines the author changed, and share the code that reads them with the transform, so the two can't disagree.
- The frame is fenced like a transform's: no storage, no network, no app page. `blob:` and `data:` addresses work.
- Everything works by keyboard, and nothing depends on hovering.
- `api` is the version of these messages. A book keeps the editor it was made with, so a message is never changed or taken away under the same number; an app that doesn't know the number doesn't offer the editor.
- An editor that needs the network, a device or the whole book should be a plugin (`src/lib/plugins/API.md`).

## Naming a book file for a reading-system script: `data-src`

A reading-system script that loads one of the book's files at runtime (an audio file, an icons sprite, a parts library) must find that file's address in a `data-src` attribute in the chapter's markup, written by the transform as a path relative to the chapter.

Why: a chapter is not always shown from its own address in the book.

- **SEED.html's preview** renders a chapter from storage and rewrites its file references to `blob:` URLs (`src/lib/blob-url/blob-url-manager.ts`): `src`, `href`, `data`, `poster`, `xlink:href` on SVG images, and `data-src` on any element. A path the script builds or reads from any other attribute resolves against the preview document, which is not at the chapter's place in the book, and loads nothing.
- **READ.html** shows a chapter either from a served address (when its service worker serves the book, as on readitinabook.com) or from `srcdoc`, whose base is the READ.html page itself. On the `srcdoc` route a relative path resolves to the reader's own site, a 404. foliate rewrites a section's static references to `blob:` URLs; for books whose scripts the reader has enabled, READ.html also rewrites every `data-src` that names one file of the book, before the chapter's scripts run (READ.html `docs/CONTENT_CONVENTIONS.md`, and `src/lib/scripting/data-src.ts` there). Nothing else is rewritten.
- **EPUB reading systems** (Apple Books, Thorium) load the chapter from its place in the package, where the relative path works as written.

So the one convention works everywhere: the transform writes the chapter-relative path in `data-src`; the script reads `data-src` and uses the value as the URL, unchanged. Where the chapter is at its own address the document resolves the relative path; where a reader has rewritten it, the value is already a `blob:` URL. A script that builds an absolute URL itself must leave a value with a scheme (`blob:`, `http:`) as it is.

The rules that follow from the two rewriters:

- One file per `data-src`, and one `data-src` per element. A value with more than one token, or that names nothing in the book, is left as written. For a second file, use a second element: a hidden `<span>` carrying its own `data-src` is the pattern (`<span class="bricks-library" data-src="../Misc/bricks/core.mpd" hidden>`). The chapter's `<body>` is available for one book-wide file when no other extension in the book uses it.
- The path is relative to the chapter (`../Audio/x.mp3` from `Text/chapter.xhtml`), never to `OEBPS/` and never absolute.
- Add a fragment in the script after reading the value (`ICONS + '#play'`), not in the attribute: the rewriters resolve the file, and a `blob:` URL with a fragment still addresses the symbol.
- Do not put the path in a custom attribute (`data-sp-icons`, `data-library`) or build it from `location`. Neither reader rewrites those, and the script loads nothing in the preview and in READ.html without a served book. This happened to the score player's icons in the 0.34.0 release; its body now carries `data-src`.
- Markup the transform writes statically (`<audio src>`, `<img src>`, `<link href>`, `<a href>`) needs no convention: both readers rewrite those already.

Worked references:

- `extensions/audio-clips/` and `extensions/carve/transformCarve.js`: `<span class="clip" data-src="../Audio/a.mp3" data-begin data-end>`; `clip-player.js` hands the value to its `<audio>` unchanged.
- `extensions/bricks/transformBricks.js`: hidden library spans, one `data-src` each.
- `extensions/score-player/`: the icons file in `data-src` on `<body>`, used as `<svg><use href="…#play"/></svg>`, with text glyphs when the book has no icons file.

## Fonts in an extension's stylesheet

A PDF can only use fonts it has the files of. Every PDF path lays the book out with the app's default PDF fonts (`src/lib/pdf/pdf-fonts.ts`: Noto Serif, Noto Sans and Noto Sans Mono, declared ahead of the book's stylesheets), and the accessible PDF stops with a list of missing fonts when a rule names only system fonts or a bare generic such as `monospace`.

- Name system fonts (Courier New, Helvetica, `system-ui`, …) on screen only: inside `@media screen`, or through a custom property whose fallback is the screen list.
- When the look needs a particular kind of face in print too, name a default PDF font in `@media print` (`'Noto Sans Mono', monospace`). `extensions/fountain/fountain.css` does the first; `extensions/bricks/bricks.css` uses `font: … var(--bricks-font, "Helvetica Neue", …)` with the property set in print.
- A font the extension ships as a file, with its `@font-face` rule, works everywhere (`extensions/abc2svg+jsyaml/themes/font.css`).

## Checking an extension

After changing a script in `assets[]` or an inline script in `previewHead`, run `npm run build:known-scripts` and commit the list it writes. A book from someone else runs scripts on that list without asking, and asks about any other; a unit test fails while a changed script is missing.

- Unit-test a transform in `src/lib/transform/test/<name>.test.ts` (see `score-player.test.ts`), rendering a source and asserting on the markup it writes.
- A reading-system script is checked where it runs: in SEED.html's preview, in READ.html opening the packaged EPUB from a file (the `srcdoc` route, where a wrong address shows first), and on a device for Apple Books. Package a small book that uses the extension, and enable its scripts in READ.html.
- A change to the book-facing contract (attributes the script reads, the files it ships) is a change for every book that installed the extension: say so in the commit, and in the changelog when a reader will notice.
