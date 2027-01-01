# SEED.html — project instructions

SEED.html (Simple EPUB Editor) is a Svelte 5 app that turns plain-text sources into EPUBs in the browser. Call the product **SEED.html** or **Simple EPUB Editor**, never bare "SEED"; the pre-2026 name must not reappear (`npm run validate` enforces this; the one sanctioned exception is `src/lib/storage/legacy-migration.ts`). The public face is https://readitinabook.com; the public source is https://github.com/stewarthaines/seed-html.

The user is the architect and runs the dev server, Storybook and deploys, and reviews changes on the staging site from real devices. Read the code before asking about it. For open design questions, discuss in prose and ask one question at a time; save option lists for genuine either/or forks.

## Invariants

- **Runes only.** `$props`, `$state`, `$derived`, `$effect`, callback props, snippets, `onclick` attributes. No `export let`, top-level `$:`, `createEventDispatcher`, `<slot>` or `on:` directives; convert any you touch (conversion table in `docs/DEVELOPMENT.md`).
- **Done means `npm run check:quick` passes for a small change, and `npm run validate` passes before any merge into `main`**: zero TypeScript errors, lint under the warning cap, tests green, the build succeeds and boots (`npm run smoke`). Fix what they report; never raise the `--max-warnings` cap, and lower it when you remove warnings. Details in `docs/QUALITY.md`.
- **Tokens, not literals.** Every colour, size and radius in a component comes from `src/styles/tokens`; never a hex in a component `<style>`. `src/styles/design-language.md` is the visual reference. Buttons use the `.btn` utility classes.
- **Logical CSS properties** (`margin-inline`, `padding-inline-start`, …) and full keyboard operability with ARIA labels are house style; RTL locales are scaffolded and must keep working.
- **Do not enable aggressive Rollup treeshaking** (`moduleSideEffects: false` and friends): Svelte 5's signal registration is a runtime side effect and the build breaks at runtime.
- **In-app copy is not documentation.** UI strings are one or two short sentences saying what the user gains; no usage hints, attribute names or option values. Every string is translated in every catalog. `locales/*.po` is the translation source; the JSON files are generated (`docs/LOCALIZATION.md`).
- **No fallback-style code** (auto-creating files or content) unless the user approves it.

## Conventions

- **Plans and design records** go in `process/` as markdown, one line per paragraph (the user reviews in Obsidian). Decisions already taken are in `process/DECISIONS.md`; read it before proposing something that may have been declined.
- **Branches and commits.** Multi-phase or structural work goes on a feature branch and merges per shippable phase; `main` is what ships. One commit per concern, staging named files only; the working tree carries long-standing untracked noise that stays out of every commit. Commit only when asked.
- **Cloud sessions** work on GitHub, on `claude/…` branches, and follow `docs/CLOUD_WORKFLOW.md`: bring in the latest `main`, run every check, push the branch, open a pull request. The author's `ready` label on it means it may be merged. `main` is merged and pushed only from the laptop. Staging holds `main` and every open pull request: run `npm run staging` whenever one is opened, pushed to or merged.
- **Changelog** lines say what the user will notice, one line each; the mechanism belongs in the commit message.
- **Release metrics.** After the version bump, `npm run metrics` runs validate and the builds and appends a line to `metrics.jsonl`; commit it with the release, and read its printed changes for anything that slipped.
- **Delegation.** Mechanical, fully specified work (scaffolding, bulk edits, transcription) can go to a cheaper-model agent with the conventions in the prompt; review its output before committing. Judgment stays in the main context.
- **Book content over the seed-bridge** is edited by the main agent; the bridge's authoring guide is the contract for that work. The `book-editor` agent (no shell, network or browser) is for bulky edits that would flood the main context, for testing whether the guide and recipes suffice on their own, and for a book the author says came from someone else, in which case the main agent stays off the bridge.
- **Extension changes don't reach a book by themselves.** A book carries its own installed copy of each extension (`SOURCE/extensions/<id>/`), which the bridge cannot write. After changing `extensions/<id>/` here, ask the user to click **Update** beside the extension in Settings, Format (development build and staging only; no refresh needed on a dev server); until then the preview runs the old code. Say so when reporting the change, and don't measure the preview as if it ran the new version.
- **User manuals** follow `docs/user/CLAUDE.md`.

## Where things are

- `docs/ARCHITECTURE.md` — how the app fits together; `docs/DEVELOPMENT.md` — feature workflow and API doc standards; `docs/TESTING.md`, `docs/LINTING.md`, `docs/STORYBOOK.md`, `docs/DEPLOYMENT.md`, `docs/CLOUD_WORKFLOW.md`, `docs/EPUB_EMBEDDING.md`.
- `docs/EXTENSIONS.md` — writing an extension: `extension.json`, where its code runs, and the `data-src` convention for book files a reading-system script loads.
- `docs/AGENT_AUTHORING.md` and `docs/agent-recipes/` — what the seed-bridge serves agents: the authoring contract, and recipes for kinds of book (`process/AGENT_RECIPES.md`). When a convention in a recipe changes, update its hosted docs page in the same commit.
- `src/styles/DESIGN_SYSTEM.md` — tokens, utilities, themes. `src/lib/*/API.md` — module contracts. `src/lib/zip/API.md` — the ZIP library that reads and writes EPUBs.
- Pipeline: plain text → `transformText.js` → `transformDom.js` → XHTML → preview. Parse XML and HTML with `DOMParser` and `querySelector`, not regular expressions.
- Storage is OPFS with an IndexedDB fallback, one project per id; browser-reload state follows the `navigationStore` pattern (`src/lib/navigation/navigation-store.ts`).
