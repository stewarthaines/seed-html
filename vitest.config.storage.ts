import { defineConfig } from 'vitest/config';
import { minifyEmbedded } from './build-scripts/minify-embedded.js';

// An instance's own `include` adds to the shared one, so leave the rest out.
const ALL_BUT_EXITS = ['src/lib/**/!(transform-exits|rtl-pages).browser.test.ts'];

/**
 * Browser-mode suites, for what only a real browser can show: what a book's
 * script can reach from the transform frame, what runs in a held book, how a
 * right-to-left book is cut into pages, and the storage backends (real Chromium
 * via Playwright): the same backend contract that runs on fakes in the unit
 * suite runs here against real OPFS, real IndexedDB, and a real Worker — any
 * fake/reality fidelity gap shows up as a unit-vs-browser diff. On-demand
 * (`npm run test:storage`), not part of `validate`.
 */
export default defineConfig({
  // As in the build, so these run on the frame and worker code that ships.
  plugins: [minifyEmbedded()],
  test: {
    name: 'storage',
    include: ['src/lib/{storage,infrastructure,preview,pdf}/**/*.browser.test.ts'],
    globalSetup: ['src/lib/test/outside-server.ts'],
    browser: {
      enabled: true,
      headless: true,
      provider: 'playwright',
      instances: [
        { browser: 'chromium' },
        // Browsers differ in what a policy stops, so the ways out are tried in each.
        // So do their page layouts, which Paged.js measures.
        { browser: 'firefox', exclude: ALL_BUT_EXITS },
        { browser: 'webkit', exclude: ALL_BUT_EXITS },
      ],
    },
  },
});
