import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import packageJson from './package.json';

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [svelte()],
  // Mirror vite.config.ts's `$lib` alias so source that imports via `$lib/…`
  // (the project convention) resolves under vitest too.
  resolve: {
    alias: {
      $lib: path.resolve(dirname, 'src/lib'),
      // Mirror vite.config.ts's icon-subset alias (see scripts/generate-icons.js).
      'phosphor-svelte': path.resolve(dirname, 'src/lib/icons/generated/index.ts'),
    },
  },
  // Mirror vite.config.ts's define so __VERSION__ resolves in unit tests too.
  define: {
    __VERSION__: JSON.stringify(packageJson.version),
  },
  test: {
    exclude: [
      'src/**/*.stories.{js,ts}',
      '**/node_modules/**',
      // Browser-mode contract tests run separately (npm run test:plugins).
      '**/*.browser.{test,spec}.{js,ts}',
    ],
    // One environment per worker, not per file: a fresh DOM for each of ~200
    // files was most of validate's time. shared-environment.ts puts back what
    // each file changes. A file that still leaks into the next is fixed, or
    // as a last resort given a project of its own with `isolate: true`.
    isolate: false,
    setupFiles: ['src/lib/test/shared-environment.ts'],
    // Mocks that install globals when imported: inlined, so each file that
    // imports one installs it afresh after the previous file's globals are
    // put back.
    server: { deps: { inline: ['opfs-mock', 'fake-indexeddb'] } },
    // Two projects, one per DOM environment: the app on happy-dom, and the
    // plugins' own unit tests on jsdom, as each plugin's vite config runs
    // them (their OPDS/WebDAV parsing needs namespaced XML, which happy-dom
    // lacks). Plugins build separately; their tests still gate validate.
    projects: [
      {
        extends: true,
        test: {
          name: 'app',
          environment: 'happy-dom',
          include: [
            'src/**/*.{test,spec}.{js,ts}',
            // The same-origin WebDAV proxy guard (functions/_shared) is plain TS.
            'functions/**/*.{test,spec}.{js,ts}',
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'plugin-units',
          environment: 'jsdom',
          include: ['plugins/*/src/**/*.{test,spec}.{js,ts}'],
        },
      },
      {
        extends: true,
        test: {
          // The hosted docs build's own modules (the release feed); jsdom for
          // its namespaced XML parsing.
          name: 'docs-site',
          environment: 'jsdom',
          include: ['docs/site/**/*.{test,spec}.js'],
        },
      },
      {
        extends: true,
        test: {
          // The local server that `npx seed-html` runs.
          name: 'npm-package',
          environment: 'node',
          include: ['npm-package/test/**/*.{test,spec}.js'],
        },
      },
    ],
    // Runs in validate via npm run test:coverage; the thresholds below are the
    // coverage ratchet (ARCHITECTURE_HEALTH workstream 3).
    coverage: {
      include: ['src/**', 'functions/**'],
      exclude: [
        // Story fixtures and mock data measure nothing about the app.
        'src/stories/**',
        '**/*.stories.*',
        // Book-side demo assets and the iframe editor run inside EPUBs, not the app.
        'src/assets/**',
        // Build-time service-worker template; never executes in this suite.
        'src/pwa/**',
        '**/*.{test,spec}.*',
        // Test-support code (fixtures, fixture generators, shared mocks) —
        // measures nothing about the app and would distort directory locks.
        'src/**/test/**',
        'src/lib/test/**',
        // Vendored third-party library (Cuelume); not maintained here.
        'src/lib/agent-bridge/cuelume.js',
      ],
      reporter: ['text-summary', 'html'],
      // Per-directory coverage locks, in the lint-ratchet spirit: set slightly
      // below current so they catch regressions without being brittle, raise
      // (never lower) as areas strengthen. Components/views are deliberately
      // unlocked — workflow-first Storybook covers them; policy extracted from
      // them lands in locked directories.
      thresholds: {
        'src/lib/services/spine/**': { statements: 95 },
        'src/lib/services/metadata/**': { statements: 95 },
        'src/lib/infrastructure/**': { statements: 95 },
        'src/lib/editor/**': { statements: 95 },
        'src/lib/zip/**': { statements: 95 },
        'src/lib/metadata/**': { statements: 95 },
        'src/lib/content/**': { statements: 95 },
        'src/lib/agent-bridge/**': { statements: 90 },
        'src/lib/transform/**': { statements: 90 },
        'src/lib/source/**': { statements: 90 },
        'src/lib/extensions/**': { statements: 85 },
      },
    },
  },
});
