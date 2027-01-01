# Quality gates

A small change is done when `npm run check:quick` passes; a branch or other work merges into `main` only when `npm run validate` passes. Validate runs every gate below across the whole repo, in about four minutes, including the coverage thresholds, the lint warning cap, and the app build booted by `npm run smoke` over HTTP and from `file://`.

The quick check is narrower, and takes about a minute: type checks whole (they cannot be narrowed), ESLint and Prettier on the changed files, the unit tests that import a changed file, and the docs build when `docs/user`, `docs/site`, `CHANGELOG.md` or `package.json` changed. A change to tooling, test setup, or the files tests read from disk rather than import (`extensions/`, `plugins/`, `src/pwa/`, `index.html`) runs the whole unit suite. It does not check coverage, the warning cap, or the build. It compares the working tree with `HEAD`; `npm run check:quick -- --base main` covers everything since the branch left `main`.

When the quick check reports no test files for a change, no unit test exercises it: say so when reporting the change, and consider whether it needs one (a story's play test, for a component).

GitHub runs validate and the browser checks it leaves out (`check:held-book`, `test:storage`, `test:plugins`) on every branch pushed there. A branch that passed there and already holds the latest `main` merges without running validate again (`docs/CLOUD_WORKFLOW.md`).

ESLint and Prettier keep caches in `node_modules/.cache/`, so repeat runs check only what changed; `npm run metrics` clears them first so release timings stay comparable.

| Gate | Command | Passes when |
| --- | --- | --- |
| Types | `npm run check` | zero TypeScript and svelte-check errors |
| Lint | `npm run lint` | zero errors and warnings under the `--max-warnings` cap |
| Tests | `npm test` | all unit tests pass |
| Build | `npm run build`, then `npm run smoke` | the single-file build succeeds, boots over HTTP and from `file://`, and stays under the compressed size limit in `scripts/smoke-build.js` |
| Docs | `npm run check:docs` | the docs site builds and its internal links, anchors and image alt text check out |

`npm run format` (Prettier) keeps formatting consistent; run it before committing.

## The lint warning ratchet

`--max-warnings` in `package.json` only goes down. A change must not add warnings; when a change removes warnings, lower the cap to the new count in the same commit. The remaining warnings are `@typescript-eslint/no-explicit-any`, typed debt paid down opportunistically: when you touch a file, type its `any`s (several carry comments naming the intended type).

## The size limit

`npm run smoke` fails when `dist/index.html` is over 390KB compressed (gzip), and prints its growth since the last release, read from the last line of `metrics.jsonl`. Raw size is printed but not limited. Before raising the limit, look for code that only works over HTTP, which ships beside the file rather than in it. A raise needs a dated reason next to the limit saying what the feature costs (`process/DECISIONS.md`).

## Rule policies

- **`any`.** New or edited code uses `unknown` plus narrowing, or the real type. Existing `any`s are the tracked debt above.
- **Console.** `console.warn` and `console.error` are fine on failure paths (the persistence-pattern try/catch). `console.log` never ships; a deliberate diagnostic needs an inline `eslint-disable-next-line no-console` with a comment saying why.
- **Empty functions.** Empty arrow functions are allowed (a swallowed `.catch(() => {})`); empty named functions and methods warn.
- **Imports.** Use `$lib/` paths in new code even where older code does not.

## Svelte components

Runes only. Prohibited: `export let`, top-level `$:`, `createEventDispatcher` and `dispatch`, `<slot>`, `on:` event directives. Use `$props()` and `$bindable()`, `$state()`, `$derived()` and `$effect()`, callback props, snippets and `onclick`-style attributes. Convert any legacy syntax in a file you touch; the conversion table is in [DEVELOPMENT.md](./DEVELOPMENT.md). `npm run check` errors on mixed runes and legacy syntax.

## Tests

Tests assert the documented contract, not incidental behaviour. When a test fails, decide whether the test or the code diverges from the contract, say which, and fix that one; "make the test pass" and "make the test match the code" are both wrong until that call is made. Unit tests cover logic; Storybook tests cover browser APIs. Mock external dependencies only. Patterns and environment limits are in [TESTING.md](./TESTING.md); shared mocks are in `src/lib/test/mocks/`.

## Build constraints

- Do not enable aggressive Rollup treeshaking (`moduleSideEffects: false`, `propertyReadSideEffects: false`, `unknownGlobalSideEffects: false`). Svelte 5 registers signals and context through runtime side effects; removing them fails at runtime with errors like `can't access property 'r1', t.l is null`. Vite's default treeshaking is tuned for Svelte.
- Modern browsers only; the app runs from a web server and from `file://`. No external library dependencies in the core app; Vite inlines every static resource into the single file.

## Where the rest lives

Feature workflow and the required outcomes for non-trivial work are in [DEVELOPMENT.md](./DEVELOPMENT.md). ESLint configuration and environment-specific rules are in [LINTING.md](./LINTING.md). Storybook patterns are in [STORYBOOK.md](./STORYBOOK.md). Other documents reference this one rather than restating the gates.
