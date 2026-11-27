# Remove Advanced mode

Status: Phase 1 done on branch `remove-advanced-mode` 2026-11-27 (validate, build and story tests pass; fresh-profile pass in playwright-b on an editable and a read-only book), not yet committed or merged. Phase 2 not started. Reviewed by Fable on 2026-11-26. The user decided on 2026-11-27 that the User Manual and the Advanced Reference retire with this change.

## Goal

Every feature is available to every author. The `Advanced mode` checkbox under Settings › General goes, and so does every check against it. Nothing that Advanced mode currently unlocks is removed; it is simply always there. The two older manuals, the User Manual and the Advanced Reference, are retired at the same time, because both are organised around the mode and were already marked for retirement in favour of the Diátaxis-style books (Your First Book, How-to Guides, Book Recipes).

## Why

The switch hides things people need, and the manuals spend steps on turning it on ("Click Settings, then General, and tick Advanced mode") before almost every how-to that goes past the basics: reader choices, accessibility, publisher and rights, the extension catalog for family-history books, Bricks. The sample family-book prompt lists the hidden catalog as one of its two traps. Agents driving the app hit the same wall. Organising the screens well does the job the mode was meant to do.

## Picking this up

This section is for an agent starting with only the default context (the repo's `CLAUDE.md`, memory index and git status).

- **Read first:** `CLAUDE.md` (invariants: runes only, tokens not literals, logical CSS properties, in-app copy rules, no fallback-style code, done means `npm run validate` passes), `docs/user/CLAUDE.md` (manual conventions), `docs/LOCALIZATION.md` (string extraction), `docs/STORYBOOK.md` (manual-shot stories), and `process/DECISIONS.md`.
- **Line numbers** in this plan were taken at commit `d6e7e51`. Treat them as pointers and re-find each site with grep before editing: `grep -rnE "advancedMode|isAdvancedMode|advanced-mode|Advanced mode|Basic mode|Basic Mode|Advanced Mode" src scripts docs locales/en.po`. In zsh, quote any `--include` glob.
- **Branch:** work on `remove-advanced-mode`, cut from `main`. Phase 1 merges to `main` when it validates; the release waits until Phase 2 has merged too (deploys are separate from `main`, so this keeps the merge-per-phase rule).
- **Commits:** one commit per concern, staging named files only. The working tree carries long-standing untracked files under `process/` that stay out of every commit. Commit only when the user asks.
- **What the user runs:** the dev server (`npm run dev`), Storybook (`npm run storybook`, port 6006) and deploys. `npm run manual-shots` needs Storybook running, so ask the user to start it. Check UI changes in the user's running dev server, or with Playwright if the user asks.
- **Commands:** `npm run validate` (types, lint, format, rename check, unit tests with coverage, docs build and link check), `npm run build`, `npm run test:stories`, `npm run i18n:extract` (merges en, de and the pot only; see `docs/LOCALIZATION.md`), `npm run check:docs`, `npm run dev:docs` (docs site on http://localhost:8080/docs/).
- **Keep this file current:** update the Status line and tick the checklist at the end as each step lands, so the next agent can see where things stand.

## What Advanced mode gates today

One persisted store, `src/lib/stores/advanced-mode.ts` (localStorage key `seedhtml_advanced_mode`), read in `App.svelte` and `SettingsView.svelte` and passed down as an `advancedMode` / `isAdvancedMode` prop. The review found no other gate under a different name, no unit tests that reference it, and nothing in the bridge, `docs/AGENT_AUTHORING.md` or `docs/agent-recipes/`.

- **Settings › You:** the Plugins section (`SettingsView.svelte` `youSections`). Plugin enablement itself is read independently of the mode (`App.svelte:226-244`).
- **Settings › This book:** Format (text format, extensions list with import, text transform, insertion templates, generators), Content transforms (page transforms, catalog), Custom metadata, Packaging, Preview, Track changes (`bookSections`). PDF and Translations are already ungated.
- **Settings › PDF:** the `Custom…` page size and margin options (already shown when a custom value is set).
- **Extensions:** importing an extension file (`handleExtensionImport`), editing an extension's licence (`ExtensionItem.svelte`), creating and editing generators (`GeneratorSettings.svelte`, including the "Advanced Mode required for extension management" note).
- **Book › Details:** the `Advanced details` disclosure in `MetadataEditor.svelte`, holding publisher, rights, subjects (with authority), contributors (with sort-as), accessibility and custom metadata (`AdvancedFields.svelte`). In the basic fields, title file-as and additional titles (`TitleEditor`), identifier type and additional identifiers (`IdentifierEditor`) and creator sort-as (`CreatorRoleEditor`), each shown today when Advanced mode is on or the field already has a value; `BasicInfoFields` passes the prop through.
- **Book › Details:** the `content.opf` tab of the right pane (`OPFPreview.svelte`); Basic mode shows only `SimpleMetadataView`, where the cover generator lives.
- **Book › Files (manifest):** individual `SOURCE/` files; otherwise a single `SEED.zip` placeholder row stands in for them (`ManifestContainer.svelte`, `ManifestTable.svelte`; both default the prop to `true`, unlike every other component).
- **Write › editor:** JavaScript, transform-script, generator and `head.xml` entries in the file menu (`EditorPane.svelte` `isEditableInBasicMode`).
- **Write › preview:** the `Source` view in the device dropdown, plus an effect that turns a persisted Source view off when the mode is off (`PreviewPane.svelte`).
- **Write › chapter dialog:** the "Include in the linear reading order" checkbox (`EditSpineItemDialog.svelte`).
- **Books › new book:** the Text format chooser (`CreateProjectDialog.svelte`).
- **Books › Import from catalog:** the free catalog URL field (`OPDSImportDialog.svelte`).
- **Settings › General:** the checkbox itself, shown only once a project exists, via a `hasProjects` prop (`App.svelte:156-159`, `:2837`; `SettingsView.svelte:86-88`, `:113`, `:1392`) that exists for nothing else.

## Decisions

**Gated sections and controls become unconditional.** Each `if (isAdvancedMode && …)` loses the mode term and keeps its other conditions (`canEditEPUBSettings`, `readOnly`, `isHttp`, plugins present). Disabled-unless-advanced controls become enabled. The `file://` conditions (`textFormats.length`, `isHttp`, `canPaginate`, `canSourceTree`) are independent of the mode and stay as they are.

**Read-only gets real guards where the mode was the only one.** Hand-importing an extension file (`SettingsView.svelte:201-205`, input at `:1494-1500`), editing an extension licence (`ExtensionItem.svelte:58`, `:141`, `:160`) and the whole of `GeneratorSettings` have no `readOnly` check; the mode was standing in for one. Pass `readOnly` to them, matching the catalog install path (`SettingsView.svelte:719`). Today the hole exists for Advanced users on an imported EPUB; without this it would be universal.

**Details keeps its disclosure and its name.** The `Advanced details` disclosure stays, closed by default and remembered as now (`seedhtml_metadata_advanced_open`), offered to everyone. "Advanced" as an adjective survives elsewhere (Settings › Format › Advanced), so the label names no mode and needs no new string. The redundant `Advanced` heading inside the fieldset (`MetadataEditor.svelte:256`) is dropped.

**In-field extras follow the disclosure.** Title file-as, additional titles, identifier type, additional identifiers and creator sort-as keep their "shown when populated" rule, with the open state of `Advanced details` taking the place of the mode (`TitleEditor.svelte:34-35`, `IdentifierEditor.svelte:36-37`, `CreatorRoleEditor.svelte:134`). The basic page stays as short as it is today for a new author, and opening the disclosure reveals everything, as Advanced mode did. `MetadataEditor` passes the disclosure's open state down in place of `advancedMode`; name the prop for what it is (for example `showAllFields`).

**The Details right pane opens on the Summary.** `OPFPreview` persists its tab with a default of `'opf'`; with the gate gone a fresh profile would land on raw XML and lose sight of the cover generator. Change the default to `'summary'`.

**Manifest shows the real SOURCE files.** The `SEED.zip` placeholder row and its UI-only `source-zip` type go; the individual `SOURCE/` files are listed for everyone. The `SEED.zip` group heading (`ManifestTable.svelte:248-251`) and the `seed-html` row stay. Packaging and unpacking don't use the placeholder (`EPUBPackager.ts:221` and `EPUBUnpacker.ts:265` are unrelated). A read-only foreign EPUB loses its made-up `SEED.zip` row, which fixes it.

**The new-book dialog always offers a text format,** with the recommended format preselected and the others in the existing closed "Other formats" disclosure, in keeping with source syntax being the author's choice.

**The stored preference is abandoned.** Nothing reads `seedhtml_advanced_mode` any more and nothing clears it; a stale boolean in localStorage is harmless.

**Plumbing goes.** Delete `src/lib/stores/advanced-mode.ts`. Remove the `advancedMode` / `isAdvancedMode` prop from every component and call site: `App.svelte`, `BooksView`, `SpineView`, `SpineSidebar`, `MetadataEditor`, `BasicInfoFields`, `AdvancedFields`, `TitleEditor`, `IdentifierEditor`, `CreatorRoleEditor`, `SubjectEditor`, `ManifestContainer` (the `else` branch and `void advancedMode` at `:143-150`, `:438`), `ManifestTable`, `ExtensionItem`, `GeneratorSettings`, `OPFPreview`, `PreviewPane` (and its Source-reset effect at `:1373-1377`), `EditorPane` (and `isEditableInBasicMode`), `EditSpineItemDialog`, `CreateProjectDialog`, `OPDSImportDialog`. Remove the `hasProjects` prop and its comments; keep `refreshHasProjects()` (`App.svelte:163-171`) because it also refreshes `knownIdentifiers` for the publish plugin, and rename it for that job. The `.advanced-mode-note` style goes with its note.

**The User Manual and the Advanced Reference are deleted, not archived.** Git history keeps them. Their folders, `docs/user/seed.html-user-manual/` and `docs/user/seed.html-advanced-reference/`, go entirely, with their entries in `BOOKS` (`docs/site/lib/books.js`), their screenshot stories and their shots. The docs site then builds three books.

**No redirects for the old URLs.** Pages under `/docs/en/user-manual/` and `/docs/en/advanced-reference/` will 404 after the next deploy. The site has no `_redirects` file today, nothing in the repo or the blog links to those pages, and the app links only to `/docs/` (`src/lib/docs/docs-url.ts`). If the user wants redirects to the docs home, that is a `public/_redirects` file for Cloudflare Pages; ask before adding one.

**Retired content is not migrated in this change.** Topics that the remaining books don't yet cover are listed under "Content left uncovered" below, for future how-to, explanation or reference pages. Writing them is separate work.

## Phases

### Phase 1 — app

Remove the store, the checkbox, every gate and every prop; add the read-only guards, the disclosure-driven extras and the Summary default, as above.

Comments that describe gates or Basic mode: `SimpleMetadataView.svelte:22`, `SpineView.svelte:97`, `:561`, `:576`, `EditorPane.svelte:138`, `:177`, `:190`, `GeneratorSettings.svelte:7`, `SettingsView.svelte:84`, `:407`, `:793`, `:1035`, `PreviewPane.svelte:1001-1002`, `settings.service.ts:48`, `:54`, `pdf-export.ts:63`, `content.service.ts:204`, `manifest/types.ts:51`.

Stories: drop the loaders' `advancedMode.current = …` lines in `src/stories/workflows/TransformPipeline.stories.svelte` (and its stale comments at `:83`, `:172`, `:194`, `:226`) and in `src/stories/manual-shots/FirstBook.stories.svelte` and `FamilyHistory.stories.svelte`. (`UserManual.stories.svelte` and `AdvancedReference.stories.svelte` are deleted in Phase 2.) Remove the `"mode"` field from every entry in `scripts/manual-shots.json` and from its `$comment`, and the mode handling in `scripts/capture-manual-shots.js` (`:10`, `:41`, `:52`). Run `npm run test:stories` in this phase, not only at the screenshot pass; `EditAndPackage.stories.svelte:57` uses `findByRole('textbox')`, which fails if more than one textbox appears.

`scripts/a11y-scan.mjs`: its `ensureDemoExtension` preamble (`:108-121`) clicks a settings section id that no longer exists and then ticks the checkbox; remove the click and the tick, keep the extension install it is there for, and update the comments at `:191` and `:211`.

Strings: remove `Advanced mode` and `Advanced Mode required for extension management` from the components, then run `npm run i18n:extract`. `Advanced` and `Advanced details` stay in use. There are no new strings, so every catalog stays complete.

Done when `npm run validate` and `npm run build` pass, `npm run test:stories` is green, the lint cap (`--max-warnings` in `package.json`) is lowered by any warnings that went with the removed code (possibly none), and a pass in the dev server with a fresh profile (no localStorage) shows each formerly gated surface, on both an editable book and a read-only imported EPUB.

### Phase 2 — manuals and docs

**Retire the two manuals.**

- Delete `docs/user/seed.html-user-manual/` and `docs/user/seed.html-advanced-reference/`.
- Remove both entries from `BOOKS` in `docs/site/lib/books.js`. The `outlineTitle` comment there uses "Go further (Advanced Mode)" as its example; replace the example, keep the function.
- Delete `src/stories/manual-shots/UserManual.stories.svelte` and `AdvancedReference.stories.svelte`, and their three entries in `scripts/manual-shots.json` (`screen-new-project.png`, `screen-import-catalog.png`, `screenshot-epub-settings.png`). The `TransformPipeline` workflow story is separate and stays.
- The `Styles/book.css` of first-book, how-to and recipes each say in a header comment that they derive from the User Manual's `book.css` (`:4`), and use `screen-new-project.png` as an example (`:41`). Reword both so they don't point at a deleted file.
- `docs/user/seed.html-first-book/outline.md:3` describes the tutorial as "separate from the User Manual and the Advanced Reference"; reword.
- `docs/user/CLAUDE.md:31`: drop the sentence about the two markdown manuals; keep the line about `sample-novel`.
- `docs/DEPLOYMENT.md:209`: say the docs site builds the books in `docs/user/` instead of naming the two manuals.
- `process/DECISIONS.md:49` ("The user manual ships as a sample SEED EPUB read inside the app"): mark it superseded by this change, and keep the part about cropped screenshots if it still applies to the remaining books.
- `docs/STORYBOOK.md`: drop the "App mode" bullet (`:317`), and any mention of the deleted stories.
- `CHANGELOG.md` and the design records in `process/` (for example `process/DOCS_SITE.md`) are history; leave them.

**Remove the mode from the remaining books.**

- **Your First Book:** the New book dialog now shows the Text format chooser, and the Write shot gains Source in the device switch. Update `docs/user/seed.html-first-book/Text/start-a-new-book.dj:13` (alt text, and `width=544` if the size changes; the width is half the PNG's pixel width) and regenerate its shots.
- **How-to Guides:** delete the "tick Advanced mode" step and the "This is in Advanced Mode" line from `let-readers-choose-servings-or-a-reading-level.dj` (`:5`, `:7`), `describe-your-books-accessibility.dj` (`:5`, `:7`) and `fill-in-the-details-a-catalog-shows.dj` (`:13`), renumbering the steps that follow. Update the mentions in `seed.html-how-to/outline.md` (`:43`, `:51`, `:55`, and the findings note at `:98`).
- **Book Recipes:** delete the mode sentence and step in `family-history-books.dj` (`:11`, `:13`). This file is the hosted page; the agent recipe in `docs/agent-recipes/` has no mention of the mode, so there is nothing to pair.
- **Screenshots:** with Storybook running, run `npm run manual-shots` and check every changed PNG before this phase merges.

**Developer docs.** `docs/SAMPLE_FAMILY_BOOK_PROMPT.md` (step 3 at `:29` and the traps note at `:107`), `src/lib/plugins/API.md:229`, `src/lib/manifest/API.md` (remove the already-stale `isAdvancedModeEnabled` at `:43` and `:676-678`), `src/lib/manifest/TESTING.md:499`, `:505`, `:838`, and `src/lib/settings/API.md`, whose `editor.advanced_mode` block (`:165`, `:188`, `:528`, `:674`) describes a setting that no longer exists in code. `docs/PERSISTENT_IFRAME_ARCHITECTURE.md:13` uses "Basic Mode" for the single-pane layout, a different sense; leave it.

Done when `npm run validate` passes (it runs `check:docs`, which catches broken links and anchors), a final grep finds no "Advanced mode", "Basic mode" or `advancedMode` outside `CHANGELOG.md` and `process/`, and `npm run dev:docs` shows the three remaining books.

### Release

With the version bump: one changelog line for the app, "Every feature is now available to everyone; the Advanced mode setting is gone.", and one for the docs, "The User Manual and the Advanced Reference are retired; the docs are Your First Book, the How-to Guides and the Book Recipes." Add an entry to `process/DECISIONS.md` recording both decisions. Then `npm run metrics` as usual.

## Outside the repo

These need the user and are not part of the code change; mention them when the work is done.

- The in-app copies of the User Manual (the user's Chrome) and the Advanced Reference (the user's Firefox, over the bridge) are ordinary SEED projects; deleting them is the user's call.
- If the sample catalog at `https://sample.readitinabook.com/catalog.xml` (built into the app, `src/lib/opds/saved-feeds.ts:25`) lists either manual as a sample book, the entry should come out. Its source is not in this repo.
- The next deploy (`npm run deploy`) removes the hosted pages.

## Content left uncovered

Topics the retired books covered that the remaining three books do not yet cover. Record here, write later.

- From the Advanced Reference: generators (writing your own), extensions (what they are, installing from file, the catalog), the publish-to-remote plugin and destinations, reading-system JavaScript in a book, the text pipeline (text transform, then page transforms), and the reference chapter.
- From the User Manual: checking a book (validation, the accessibility check is partly covered by "Find accessibility problems"), workflows (Bricks and other extension-led books), "Beyond writing" for designers and developers, and a tour of Settings.

## Risks

- **Settings that change the book are one click away for everyone:** Track changes (review lock-down), Packaging's include-SEED.html, and the linear reading-order checkbox, as well as the Source view and JavaScript files. All are off or unchanged by default and do nothing unless used; `readOnly` governs editing.
- **A busier first run.** A new author meets a longer Settings list and a text-format choice on their first book. Settings is sectioned and the format is preselected, so it costs space rather than decisions.
- **`head.xml` appears in every author's file menu** and is created on first save for older projects (`SpineView.svelte:561-570`). This auto-creation already exists; it now reaches everyone.
- **The manifest grows** for books with many SOURCE files. It is grouped already; check it on a large book (Parry or Haines).
- **The docs lose reference material** until the topics under "Content left uncovered" are written.
- **Screenshots drift** if the regeneration is skipped.

## Checklist

- [x] Branch `remove-advanced-mode` cut from `main`
- [x] Phase 1: store, checkbox, gates, props and `hasProjects` removed
- [x] Phase 1: read-only guards on extension import, licence editing and generators
- [x] Phase 1: in-field extras follow the `Advanced details` disclosure
- [x] Phase 1: Details right pane defaults to Summary
- [x] Phase 1: manifest lists SOURCE files; placeholder gone
- [x] Phase 1: comments, stories, `manual-shots.json` mode field, capture script, `a11y-scan.mjs`
- [x] Phase 1: strings removed and extracted
- [x] Phase 1: validate, build and story tests pass; lint cap checked; fresh-profile pass on an editable and a read-only book
- [ ] Phase 1 merged to `main`
- [ ] Phase 2: two manuals deleted with their `BOOKS` entries, stories and shots
- [ ] Phase 2: references to the retired manuals reworded (book.css comments, first-book outline, `docs/user/CLAUDE.md`, `DEPLOYMENT.md`, `DECISIONS.md`, `STORYBOOK.md`)
- [ ] Phase 2: mode removed from Your First Book, How-to Guides and Book Recipes
- [ ] Phase 2: developer docs updated
- [ ] Phase 2: shots regenerated and checked; validate passes; final grep clean
- [ ] Phase 2 merged to `main`
- [ ] Release: changelog lines, `DECISIONS.md` entry, metrics
- [ ] Told the user about the in-app manual copies, the sample catalog and the deploy
