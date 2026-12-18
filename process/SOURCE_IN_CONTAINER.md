# The source travels as a folder, not an archive

Status: 18 December 2026. Reviewed against the code and specs (Fable, same day); findings folded in. Phases 0–2 done on branch `source-in-container`; phase 3: KOReader on the Kobo Clara 2E opens Gorani with no zip errors in crash.log (18 December); Books on macOS and iOS and the in-app EPUBCheck are good (author, same day). Java EPUBCheck not run (author satisfied with the in-app check). Thorium and READ.html not checked.

## Why

Every book SEED.html packages carries its plain-text source, settings, transform scripts and extensions, so that the text and the means of turning it into the book travel together. No one uses this today; it is a long-term bet that a reader, archivist or future tool may want the source of a book, not only its XHTML.

Today the source travels as `SEED.zip`, a ZIP stored uncompressed at the root of the EPUB (itself a ZIP), last before the central directory. The choice of a nested archive was arbitrary.

It has a cost, found on 18 December 2026: KOReader (crengine) cannot open Gorani Songbook. crengine finds a ZIP's central directory by scanning back up to 64 buffers of about 1 KB from the end for the end-of-central-directory signature; a hit only breaks the inner loop, so the record found in the earliest buffer scanned wins (`LVZipArc::ReadContents` in `crengine/src/lvstream.cpp`). The stored `SEED.zip` ends right before the outer central directory, so its own end record wins. Gorani then parses as a few junk entries and is rejected as "unsupported"; other SEED.html books parse as none, which sends crengine to its slower local-header scan ("zip file corrupted or invalid: trying alternative processing" in `crash.log`), so they open slowly. A copy of Gorani re-zipped with `SEED.zip` deflated opened, as did copies without `SEED.zip`. SEED.html's own reader takes the last end record (`src/lib/zip/zip-reader.ts`), so it was never affected.

Deflating `SEED.zip` would fix KOReader but keep a container inside a container. For the long-term aim, the source is better as plain files a person sees as soon as they unzip the book.

## The change

Packaging writes the workspace's `SOURCE/` tree straight into the EPUB as ordinary entries under `SOURCE/`, with the same paths as in the workspace. No `SEED.zip`.

A `SOURCE/README.txt`, written at packaging time in English (author's decision), says in a few plain sentences what the folder is: the source the book was made from, which file holds the settings, where the chapter texts and the transform scripts are, and that SEED.html (readitinabook.com) reads it back. It is never stored in the workspace: both import routes skip it, and packaging ignores a workspace file of that name (compared case-insensitively, since EPUBCheck's duplicate-name check OPF-060 folds case). The name is reserved; `src/lib/source/API.md` says so.

The package document points to it with one linked resource in its metadata, so the source is discoverable from the OPF itself. It uses the app's existing vocabulary, `seedhtml:` (`SEEDHTML_PREFIX` in `src/lib/epub/opf-utils.ts`, already used for `seedhtml:viewport`), not a new prefix:

```xml
<link rel="seedhtml:source" href="../SOURCE/README.txt" media-type="text/plain"/>
```

`generateOPF` (`opf-utils.ts`) already builds the `prefix` attribute and adds `seedhtml:` when it emits the viewport; it adds it the same way when it emits the source link, and does not add it twice. The `href` is computed from the rootfile's directory (from `container.xml`), never written as a literal, so an OPF at the container root gets `SOURCE/README.txt`. EPUB 2 packages get no link (`<link>` and `prefix` are EPUB 3 only).

The prefix URI moves to `https://readitinabook.com/vocab/#` (author's decision), and a page at `https://readitinabook.com/vocab/` defines `seedhtml:viewport` and `seedhtml:source`. The old URI, `https://github.com/stewarthaines/seed-html/vocab/#`, was picked by an agent in be44a92 (11 August 2026), never resolved and was never recorded; only fixed-layout books carry it. The app finds its properties by name and ignores the declared URI, and every save regenerates the `prefix` attribute, so a book migrates on its next save and copies already sent out are harmless. The change is `SEEDHTML_PREFIX_URI` in `opf-utils.ts` and its test in `opf-utils.test.ts`; it can land with phase 0 or 2, but the page goes up first.

## Where the link is written

Today the packager passes the stored OPF through untouched. The link is a packaging-time fact (it exists only when the source is included), so it is added to the OPF bytes as they go into the package, not to the stored OPF. Two ways, to choose at implementation: regenerate through `generateOPF` with a flag, or a narrow DOM edit (parse, remove any existing `seedhtml:source` link, add one, ensure the prefix) and serialise. The second must be checked for serialiser differences between browsers, and tests must work around happy-dom's XML namespace limits (stub as other OPF tests do).

Either way the packager is idempotent: it removes any `seedhtml:source` link before adding one, so a stored OPF that came in carrying one (from a book opened in an older app) never gets two. Import also removes it from the stored OPF.

## What the spec and EPUBCheck allow

EPUB 3.3 §4.2.2 lets EPUB creators locate files "in any location descendant from the root directory, provided they are not within the META-INF directory", which §4.2.6 reserves for the OCF files it lists. So `SOURCE/` at the root is conformant, and `META-INF/` is not an option. (§3.4's mention of data files travelling with a publication is about manifest-listed resources and is not the basis here.)

§5.5.6: a `link` in the package metadata identifies a linked resource, which is not a publication resource and must not be in the manifest (EPUBCheck OPF-067); inside the container it needs `media-type` (OPF-093). §D.1.4–D.1.5: a declared custom prefix is valid; EPUBCheck does not dereference its URI.

EPUBCheck (w3c/epubcheck, `OCFChecker.java`): a container file neither in the manifest nor named by a `link` gets `OPF-003`, whose severity is USAGE (`DefaultSeverities.java`), not shown by default. The README, named by the link, is declared; every other `SOURCE/` file gets an OPF-003 usage message, many where `SEED.zip` gave one. `epubcheck-ts` 0.3.9 defines `OPF-003` but never emits it. `docs/EPUB_EMBEDDING.md` calls `OPF-003` a warning; that is corrected here.

Filenames become visible to checks they were hidden from inside `SEED.zip`: PKG-009 (ERROR: `" * : < > ? \ |`), PKG-010 (WARNING: spaces), PKG-012 (USAGE: non-ASCII), in both checkers. Packaging applies the same rule as import (below) and the EPUBCheck step includes a book with awkward names.

## Code

`EPUBPackager.readWorkspaceFiles`: replace the `createSourceZip` call with one `WorkspaceFile` per `SOURCE/` file, keeping what `createSourceZip` does to them: track-changes base snapshots (`SOURCE/main/<path>`) go as a diff when smaller (`tryEncodeBaseDiff`, `basePatchPath`). Files that import would refuse (`validateSourcePath`: `.DS_Store`, `Thumbs.db`, reserved Windows names, the PKG-009 characters) are left out with a warning, so a packaged source always imports. Compression comes from `optimizeCompression` per file, as for the book's own files. Add `SOURCE/README.txt` and the link. `includeSource: false` leaves out the folder, the README and the link.

`optimizeCompression`: drop `zip` from the store list, so no stored ZIP of any kind sits inside a book (a stored `.zip` asset near the end would reproduce the KOReader failure).

`ZipWriter`: set general-purpose bit 11 (UTF-8 names), so non-ASCII `SOURCE/` names show correctly in desktop unzip tools.

`EPUBUnpacker`: route entries on their normalised name (`sanitizeSourcePath`), not a raw `startsWith('SOURCE/')`, so `/SOURCE/x`, `SOURCE//x`, `./SOURCE/x` or `SOURCE\x` cannot reach the workspace's `SOURCE/` through the generic write unvalidated; an entry whose normalised name differs from its raw name is skipped and reported. `SOURCE/` entries go through the checks and two-pass base rehydration that `extractSourceZip` does now. Refactor `extractSourceZip` into a function over a list of entries, used for both the folder and a legacy archive; in it, an invalid name skips that one file and reports it rather than aborting the whole source import. Skip `SOURCE/README.txt` on both routes. Remove the `seedhtml:source` link from the stored OPF. When both a full base `SOURCE/main/X` and `SOURCE/main/X.patch` are present, prefer the full copy.

Legacy archive: `SEED.zip` and `SOURCE.zip` are recognised at the container root only (today any depth matches, so a `SOURCE/…/SEED.zip` or a foreign book's `OEBPS/downloads/SOURCE.zip` would be taken as the source). A book with both a `SOURCE/` folder and a root archive (none should exist) takes the folder and reports the archive as skipped.

`workspaceIsReadOnly` needs no change for this plan. A foreign EPUB containing any `SOURCE/` file is already treated as editable today (raw write); whether editability should instead need `SOURCE/settings.json` is a separate question, noted in DECISIONS when settled.

## Older apps opening new books

A book from the new version opened in an app from before phase 1 still imports: the raw write puts every `SOURCE/` entry in the workspace, so it is editable. What it gets wrong: it keeps `SOURCE/README.txt` and the link, and repackaging there puts the README into `SEED.zip`; track-changes bases stored as `.patch` are not rehydrated, so that app captures a fresh base beside the stale patch. Phase 1 handles the README and the link on the way back in, and the full-copy-wins rule handles the bases. Old apps are rare (a stale cached app or the npm package); this is a known limit, not something to engineer around further.

## The file list

The Manifest view's file table (`ManifestTable.svelte`) shows the source as one flat group headed `SEED.zip` (`SOURCE_ARCHIVE_NAME`), with `SEED.html` in it. It becomes a `SOURCE/` group whose folders are disclosure groups like the manifest's (author's request): one heading per folder that directly holds files (`SOURCE/text/`, `SOURCE/scripts/`, `SOURCE/extensions/abc2svg+jsyaml/`, …), indented by depth, collapsible, with the collapsed state kept in `seedhtml_manifest_collapsed_groups` as the manifest's folders are. The grouping already written for manifest hrefs is reused for source paths rather than written twice. `SEED.html`, a root-level payload, moves to the root rows or the Package Files group. This part does not depend on the packaging change and can land first.

## Other places that name SEED.zip

Code and comments: `ManifestPreview.svelte` (the archive preview becomes previews of single files), `workspace.service.ts` `listUnmanifestedFiles`, `package-as-read.ts`, `package-as-seed.ts`, `seed-html.ts`, `App.svelte`, `src/lib/spine/chapter-metadata.ts`, `src/lib/i18n/index.ts`, the photo-regions and audio-clip-editor plugin comments, `src/lib/source/` (API.md, index, types, utils; `SOURCE_ARCHIVE_NAME` stays for import only), `src/lib/transform/API.md`, `src/lib/manifest/TESTING.md`, `scripts/i18n-lint.mjs` (allow-list terms).

Docs: `docs/EPUB_EMBEDDING.md` (structure, manifest treatment, the `OPF-003` severity, extraction instructions, which become "unzip the book; the source is in `SOURCE/`"), `docs/ARCHITECTURE.md`, `docs/AGENT_AUTHORING.md`, `docs/COMPARISON.md`, `docs/DEPLOYMENT.md`, `docs/blog_drafts/easier-input-better-output.md`, `CLAUDE.md`, `.claude/agents/book-editor.md`, `process/DECISIONS.md` (two mentions), the hosted user docs where they mention `SEED.zip`. The vocabulary page on readitinabook.com.

## Tests

Existing tests to rewrite: `src/lib/source/test/*` (including `mocks/zip-library.mock.ts`), `EPUBPackager.test.ts`, `EPUBUnpacker.test.ts`, `src/lib/extensions/test/integration.test.ts`.

Packager: a packaged book has `SOURCE/` entries matching the workspace, base snapshots as patches, `SOURCE/README.txt`, one link with a computed href and the `seedhtml` prefix declared once, no `SEED.zip`, and one end-of-central-directory signature in the file (true for fixtures; the store-list change keeps it so in practice). A workspace `SOURCE/readme.txt` and an incoming link do not produce duplicates. Invalid source names are left out. EPUB 2 and root-level OPF cases.

Unpacker: the folder imports to the same workspace as the old archive did (round trip); base snapshots rehydrate; README skipped; link removed; aliased names skipped; one bad name skips one file; archives recognised only at the root; a legacy `SEED.zip` and `SOURCE.zip` still import. `includeSource: false` writes none of it.

## Checks on real readers

KOReader on the author's Kobo Clara 2E: Gorani Songbook and a small book open without "zip file corrupted" in `crash.log`. Apple Books (iPad), Thorium and READ.html open a packaged book as before. Java EPUBCheck (jar download, with the author's permission) on a packaged book: no messages at default severity, none for the link, and the filename cases.

## Changelog

Added or Changed, one line, e.g. "Books open in KOReader, and their plain-text source is a `SOURCE` folder anyone can see by unzipping the book."

## Open

- Report the EOCD scan to crengine upstream.

## Phases

0. The file list's `SOURCE/` folder groups. Independent; can land any time.
1. Unpacker reads a `SOURCE/` folder through validated routing, rehydrates bases, skips the README, removes the link; archives at the root only; per-file skips. Older apps already open folder books through the raw write; this phase makes them come in correctly.
2. Packager writes the folder, README and link; store-list and UTF-8-flag changes; the vocabulary page at readitinabook.com/vocab/ and the new prefix URI; preview and docs follow. One release with phase 1 or after it.
3. Device and EPUBCheck checks; DECISIONS updated.
