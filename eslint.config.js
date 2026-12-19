import js from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import svelte from 'eslint-plugin-svelte';
import svelteParser from 'svelte-eslint-parser';
import globals from 'globals';

// The `globals` package ships a browser key with stray whitespace
// ("AudioWorkletGlobalScope "), which ESLint 9 rejects. Trim all keys.
const trimGlobals = source =>
  Object.fromEntries(Object.entries(source).map(([key, value]) => [key.trim(), value]));
const browserGlobals = trimGlobals(globals.browser);
const nodeGlobals = trimGlobals(globals.node);
const jestGlobals = trimGlobals(globals.jest);

// Rules shared by the TS/JS and Svelte passes. Errors block; the noisier
// stylistic rules stay warnings so they can be ratcheted down over time.
const sharedRules = {
  '@typescript-eslint/no-unused-vars': [
    'error',
    { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
  ],
  '@typescript-eslint/no-explicit-any': 'warn',
  // Empty arrows are intentional no-ops (swallowed .catch(), vi.fn stubs);
  // empty named functions/methods still warn.
  '@typescript-eslint/no-empty-function': ['warn', { allow: ['arrowFunctions'] }],
  // warn/error are the sanctioned failure-path logging (see docs/QUALITY.md);
  // console.log never ships.
  'no-console': ['warn', { allow: ['warn', 'error'] }],
  '@typescript-eslint/prefer-as-const': 'warn',
};

export default [
  js.configs.recommended,
  {
    files: ['**/*.{js,ts,mjs,cjs}'],
    languageOptions: {
      parser: tsparser,
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...browserGlobals,
        ...nodeGlobals,
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
    },
    rules: {
      ...tseslint.configs.recommended.rules,
      ...sharedRules,
    },
  },
  {
    // TypeScript already reports undefined identifiers, and core `no-undef`
    // false-positives on type-only names (NodeListOf, HTMLCollectionOf).
    // `npm run check` (svelte-check/tsc) is the authority here.
    files: ['**/*.ts'],
    rules: {
      'no-undef': 'off',
    },
  },
  {
    files: ['**/*.svelte'],
    languageOptions: {
      parser: svelteParser,
      parserOptions: {
        parser: tsparser,
        ecmaVersion: 2022,
        sourceType: 'module',
      },
      globals: {
        ...browserGlobals,
      },
    },
    plugins: {
      svelte,
      '@typescript-eslint': tseslint,
    },
    rules: {
      ...svelte.configs.recommended.rules,
      ...tseslint.configs.recommended.rules,
      ...sharedRules,
      // Components are TypeScript; tsc owns undefined-symbol checking.
      'no-undef': 'off',
      // Allow unnecessary escape in regex for clarity
      'no-useless-escape': 'warn',
      // Allow case declarations
      'no-case-declarations': 'warn',
    },
  },
  {
    files: ['src/stories/**/*.{js,ts,svelte}'],
    rules: {
      // More lenient rules for story/demo files
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      'no-console': 'off',
      'no-case-declarations': 'off',
      'no-self-assign': 'off',
      'no-useless-escape': 'off',
      'no-undef': 'off',
    },
  },
  {
    // Test files and their support code (mocks, fixtures, test helpers).
    files: [
      '**/*.test.{js,ts}',
      '**/*.spec.{js,ts}',
      '**/test/**/*.{js,ts}',
      '**/*.mock.{js,ts}',
      '**/fixtures/**/*.{js,ts}',
    ],
    languageOptions: {
      globals: {
        ...browserGlobals,
        ...jestGlobals,
        // Vitest globals not covered by the `jest` set
        vi: 'readonly',
        global: 'writable',
      },
    },
    rules: {
      // More lenient rules for test files
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      'no-console': 'off',
    },
  },
  {
    files: [
      'scripts/**/*.{js,mjs,cjs}',
      'build-scripts/**/*.{js,cjs}',
      // The npm package's CLI sources (its staged payload is ignored below).
      'npm-package/**/*.mjs',
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...nodeGlobals,
        // Plus browser globals for Playwright
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
      },
    },
    rules: {
      // More lenient for Node.js scripts
      'no-console': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      // Allow require()/module.exports in Node.js CommonJS scripts
      '@typescript-eslint/no-var-requires': 'off',
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    // The service workers: the build pastes src/pwa/book-relay.js into each
    // template at its include line (src/pwa/worker-build.js), so the relay's
    // functions are defined there and used here, which lint cannot see.
    files: ['src/pwa/sw-template.js', 'src/pwa/read-sw-template.js'],
    languageOptions: {
      globals: {
        parseBookRoute: 'readonly',
        askPageForBookFile: 'readonly',
        bookFileResponse: 'readonly',
      },
    },
  },
  {
    files: ['src/pwa/book-relay.js'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { varsIgnorePattern: '^(parseBookRoute|askPageForBookFile|bookFileResponse)$' },
      ],
    },
  },
  {
    ignores: [
      'dist/',
      'dist-docs-dev/',
      'build/',
      '.svelte-kit/',
      'node_modules/',
      '__screenshots__/',
      'storybook-static/',
      'coverage/',
      '.claude/',
      // wrangler pages dev scratch bundles (untracked; generated worker code).
      '.wrangler/',
      // Local Python virtualenv (untracked) — not app code.
      '.venv/',
      // Playwright MCP scratch (untracked): page snapshots, and staged copies
      // of a book's own transform scripts — a project's code, not the app's.
      '.playwright-mcp/',
      // npm package staging (untracked): the built app payload plus copies of
      // scripts/agent-bridge.mjs and docs/, staged by sync-assets.mjs at pack
      // time. The package's own sources (bin/, lib/, *.mjs) stay linted.
      'npm-package/dist/',
      'npm-package/scripts/',
      'npm-package/docs/',
      'npm-package/node_modules/',
      // Vendored third-party runtime asset (MIT), served dev-only beside the
      // agent bridge module. Not app code; upstream formatting is left intact.
      'src/lib/agent-bridge/cuelume.js',
      // Workspace plugin sources are linted by this config; only their build
      // output and per-package deps are excluded.
      'plugins/*/dist/',
      'plugins/*/node_modules/',
      'plugins/*/vite.config.ts',
      // Extensions catalog: vendored 3rd-party libs + example transform scripts,
      // served as-is (mirrors src/assets and plugins/); not linted as app modules.
      'extensions/',
      '*.config.js',
      '*.config.ts',
      '.storybook/',
      // Runtime-injected / vendored assets (eval'd in a sandbox or bundled
      // third-party code) — not linted as app modules. Behaviour of the
      // transform scripts is covered by the transform test suite instead.
      'src/assets/**',
      '**/*.min.js',
      // Vendored Paged.js polyfill, served as-is (not named *.min.js).
      'public/paged.polyfill.js',
      // Vendored READ.html reader build (minified) — see public/read/VENDORED.md.
      'public/read/**',
      // Vendored virtual screen reader bundle — see public/sr-preview/VENDORED.md.
      'public/sr-preview/**',
      // Vendored foliate-js renderer for the READ.html device preview — see
      // public/foliate/VENDORED.md.
      'public/foliate/**',
      // Vendored Chromium XML tree viewer for the Source view (kept close to
      // upstream for diffability — see the file's provenance header).
      'public/xml-tree-viewer/**',
      // Ignore specific generated files
      '**/lcov-report/',
      '**/coverage-report/',
      '**/.nyc_output/',
      // Ignore auto-generated documentation
      '**/api-docs/',
      '**/typedoc/',
    ],
  },
];
