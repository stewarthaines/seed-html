# Bring the build size down, and stop raising the limit

## Context

The single-file build is 1397.9KB (403.1KB compressed) at 0.39.0, against a limit of 1400KB, so the next feature breaks validation. The sizes below were measured on 2026-12-29. The limit has been raised six times since July. The user asked whether anything can be done, with Fable's view.

**Findings** (Fable's assessment, checked against the code; sizes measured on today's build):

- Something can be done: about 62KB raw and 20KB compressed comes out with no change for users. That puts the app back near its size at 0.34.0 (1334KB / 377KB).
- There is no large waste beyond that. The rest is features, about half of it Svelte components. The July cleanup already took the unused icons and styles.
- Compressed size is what people pay for: the download, and the copy inside an EPUB that includes SEED.html (off by default). Raw size only affects startup, and that effect has not been measured.
- Size is also a small part of a first visit: the service worker then fetches about 8MB of other files.

The work goes on a branch, `smaller-build`, one commit per step.

## Step 1: minify the scripts embedded as text (−28.8KB raw, −7.8KB compressed, measured)

Files imported with `?raw` go into the build with all their comments. `editor.js` alone is 39KB and minifies to 17KB.

- Add a small Vite plugin in `build-scripts/`, used by `vite.config.ts` for builds only. It minifies a named list with esbuild, which Vite already includes: `src/assets/iframe/{editor.js,fence.js,extension-editor.js,editor.css}` and `src/lib/storage/opfs-worker.js`.
- Fail the build if a listed file is missing.
- Leave `src/assets/universal/*` as written: authors get those as starter scripts and styles.
- The fence keeps working: `fenced-frame.ts` computes its hashes from the imported text at runtime.
- Use the same plugin in `vitest.config.storage.ts`, so the escape tests run on the code that ships.

## Step 2: move the PDF measuring code beside the file (−33KB raw, about −12KB compressed)

`describeBook` serves only the accessible PDF plugin, which only works over HTTP. From disk, this code can never run.

- Move out: `page-description.ts`, `svg-drawing.ts`, `generated-content.ts`, `counter-styles.ts`, `font-files.ts` and `image-files.ts` in `src/lib/pdf/`. Together they are 33.5KB minified.
- Keep in: `pdf-export.ts` and the layout half of `accessible-pdf.ts`, which share the app's storage and settings code. Fable suggested moving the whole folder; that would copy those shared parts.
- Build them into one file, `dist/pdf/measure.js`, and load it by URL when a PDF is made. Follow the agent bridge: a dev route and a build step in `vite.config.ts`.
- `image-files.ts` uses `translate` for one message; pass that in, so translations aren't duplicated.
- Add the file to `PRECACHE_URLS` in `src/pwa/sw-template.js`, so making a PDF still works offline.
- Add a check to `scripts/smoke-build.js`: the file exists, and its code is not in the app.
- If the file can't be loaded, making the PDF fails with a message. No fallback copy.

## Step 3: a limit that works

- In `scripts/smoke-build.js`, make **compressed** size the limit, at 390KB (about 383KB expected after steps 1 and 2). Drop the raw limit but keep printing raw size.
- Print the growth since the last release, from `sizes.app` in `metrics.jsonl`, on every run, so growth shows while a feature is being built.
- Replace the long comment about past raises with the rule, and correct its claim that the file is in every published EPUB.
- Add to `process/DECISIONS.md`: code that only works over HTTP ships beside the file, not in it; raising the limit needs a dated reason saying what the feature costs.
- Update `docs/QUALITY.md`, and the changelog with one line about a smaller download.

## Not doing

| Idea                             | Why not                                                                                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Compress the app inside itself   | Halves the raw number, but the web download grows by about 78KB (Fable's figure) and embedded copies gain nothing |
| Shorter style names              | 22KB raw but only 1.4KB compressed                                                                                |
| Share styles between components  | 0.4KB compressed for exact duplicates                                                                             |
| Another minifier or newer target | No measured gain                                                                                                  |
| Replace the YAML library         | Could change how authors' chapter settings are read                                                               |

**Kept for later, if the limit gets close again:** one shared icon component (about 20KB raw, 3KB compressed), and our own pane splitter in place of paneforge (about 30KB raw, 9KB compressed, with risk to keyboard and right-to-left resizing). Both are Fable's estimates.

## Verification

- `npm run validate` after each step, with the size before and after in each commit message.
- Step 1: `npm run test:storage` (escape tests in three browsers, now on minified code) and `npm run check:held-book`.
- Step 2: in the built app, make an accessible PDF of the same book before and after, in Chromium and Firefox, and compare page count, text, fonts and images. Repeat once offline. Check the dev server route too.
- From disk: the app opens and does not offer the PDF plugin, as now.
- Merging into `main`, pushing and any preview deploy wait for the user's word.
