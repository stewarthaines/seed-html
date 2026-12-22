#!/usr/bin/env node
/**
 * The quick check: what counts as done for a small change. Validate stays the
 * gate before a merge (docs/QUALITY.md); this runs the same checks on the
 * files the change touches, so a localized edit isn't four minutes of waiting.
 *
 *   node scripts/check-quick.mjs [--base <ref>]
 *
 * The change is the working tree against HEAD, plus untracked files; with
 * --base <ref> (e.g. main), everything since this branch left <ref>.
 *
 * - Type checks run whole: svelte-check and tsc cannot be narrowed.
 * - ESLint and Prettier run on the changed files. The warning cap is a
 *   whole-repo count, so only validate enforces it.
 * - Unit tests run if they import a changed file (`vitest related`). A change
 *   to tooling, test setup, or files tests read from disk runs the whole suite.
 * - The hosted docs build runs when docs/user, docs/site, the changelog or
 *   package.json changed.
 * - Not run here, only in validate: coverage thresholds, the warning cap, and
 *   the app build with its smoke test.
 * - The rename and README guards are fast, so they run whole.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const baseArg = process.argv.indexOf('--base');
const baseRef = baseArg > -1 ? process.argv[baseArg + 1] : 'HEAD';
if (!baseRef || baseRef.startsWith('-')) stop('--base needs a git ref, e.g. --base main.');

/** @param {string} message */
function stop(message) {
  console.error(`✖ check:quick: ${message}`);
  process.exit(2);
}

/** NUL-separated so non-ASCII paths come through unquoted; a git failure stops the run. */
function git(/** @type {string[]} */ args) {
  const result = spawnSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8' });
  if (result.status !== 0) stop(`git ${args.join(' ')} failed:\n${result.stderr.trim()}`);
  return result.stdout;
}
const list = (/** @type {string} */ out) => out.split('\0').filter(Boolean);

// Against a branch, diff from where this one left it, so changes made only on
// the other branch don't count as this change.
const base = baseRef === 'HEAD' ? 'HEAD' : git(['merge-base', baseRef, 'HEAD']).trim();

const changed = [
  ...new Set([
    ...list(git(['diff', '-z', '--name-only', '--diff-filter=d', base])),
    ...list(git(['ls-files', '-z', '--others', '--exclude-standard'])),
  ]),
].filter(file => existsSync(file));

if (changed.length === 0) {
  console.log(`check:quick: nothing changed against ${baseRef}.`);
  process.exit(0);
}

// Changes that reach tests outside the import graph run the whole suite:
// tooling and test setup, and the files tests read from disk rather than
// import (extension transforms, the service worker, plugin sources,
// index.html, package.json).
const BROAD = [
  /^package(-lock)?\.json$/,
  /^vitest\.config/,
  /^vite\.config/,
  /^svelte\.config/,
  /^tsconfig/,
  /^eslint\.config/,
  /^\.prettier/,
  /^src\/lib\/test\//,
  /^extensions\//,
  /^plugins\//,
  /^src\/pwa\//,
  /^index\.html$/,
];
const broad = changed.some(file => BROAD.some(pattern => pattern.test(file)));

const lintable = changed.filter(file => /\.(js|mjs|cjs|ts|svelte)$/.test(file));
// The docs build also reads the changelog (the release feed) and the version.
const docs = changed.some(file =>
  /^docs\/(user|site)\/|^CHANGELOG\.md$|^package\.json$/.test(file)
);

/** @type {{ name: string, cmd: string, args: string[] }[]} */
const steps = [
  { name: 'check', cmd: 'npm', args: ['run', 'check'] },
  ...(lintable.length > 0
    ? [
        {
          name: 'lint (changed files)',
          cmd: 'npx',
          args: [
            'eslint',
            '--cache',
            '--cache-location',
            'node_modules/.cache/eslint/',
            '--no-warn-ignored',
            ...lintable,
          ],
        },
      ]
    : []),
  {
    name: 'format (changed files)',
    cmd: 'npx',
    args: ['prettier', '--check', '--cache', '--ignore-unknown', ...changed],
  },
  { name: 'check:rename', cmd: 'npm', args: ['run', 'check:rename'] },
  { name: 'check:readme', cmd: 'npm', args: ['run', 'check:readme'] },
  broad
    ? { name: 'unit tests (all)', cmd: 'npm', args: ['test'] }
    : {
        name: 'unit tests (related)',
        cmd: 'npx',
        args: [
          'vitest',
          'related',
          '--run',
          '--config',
          'vitest.config.unit.ts',
          '--passWithNoTests',
          ...changed,
        ],
      },
  ...(docs ? [{ name: 'check:docs', cmd: 'npm', args: ['run', 'check:docs'] }] : []),
];

console.log(`check:quick: ${changed.length} changed file(s) against ${baseRef}.`);
const timings = [];
for (const step of steps) {
  console.log(`\n▶ ${step.name}`);
  const started = performance.now();
  const result = spawnSync(step.cmd, step.args, { stdio: 'inherit' });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  timings.push(`${step.name} ${seconds}s`);
  if (result.status !== 0) {
    console.error(`\n✖ check:quick: ${step.name} failed (${timings.join(', ')}).`);
    process.exit(result.status ?? 1);
  }
}
console.log(`\n✔ check:quick passed: ${timings.join(', ')}.`);
console.log('Run npm run validate before merging.');
