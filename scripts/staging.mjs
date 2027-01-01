#!/usr/bin/env node
/**
 * Puts branches on staging: the latest `main` with each branch merged in, as
 * one commit on GitHub's `staging` branch, which Cloudflare then builds.
 *
 *   npm run staging -- claude/some-branch [another-branch]
 *   npm run staging -- main             main alone
 *   npm run staging -- --dry-run …      everything but the push
 *
 * Branches are read from GitHub, so push yours first. Your checkout is not
 * touched. Each commit follows the last one on staging, so nothing is forced.
 * Never merge `staging` itself (docs/CLOUD_WORKFLOW.md).
 */
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const branches = args.filter(arg => arg !== '--dry-run' && arg !== 'main');
if (args.length === 0 || branches.some(name => name.startsWith('-')))
  stop('name the branches to put on staging, or main for main alone.');
if (args.length === 1 && dryRun) stop('--dry-run needs a branch, or main.');

/** @param {string} message @returns {never} */
function stop(message) {
  console.error(`✖ staging: ${message}`);
  process.exit(1);
}

/** @param {...string} command */
const tryGit = (...command) => spawnSync('git', command, { encoding: 'utf8' });
/** @param {...string} command */
function git(...command) {
  const { status, stdout, stderr } = tryGit(...command);
  if (status !== 0) stop(`git ${command.join(' ')} failed:\n${(stderr || stdout).trim()}`);
  return stdout.trim();
}

// A cloud session's `origin` is GitHub; the laptop's is Codeberg, with GitHub
// beside it as `github`.
const remote = git('remote')
  .split('\n')
  .find(name => /github\.com/.test(git('remote', 'get-url', name)));
if (!remote) stop('no remote here fetches from GitHub.');

/** The commit a branch on GitHub is at, fetched; null when there is no such branch. */
function fetched(/** @type {string} */ name) {
  const ref = `refs/remotes/${remote}/${name}`;
  if (tryGit('fetch', '--quiet', remote, `+refs/heads/${name}:${ref}`).status !== 0) return null;
  return git('rev-parse', ref);
}

const main = fetched('main') ?? stop('main could not be fetched from GitHub.');
const previous = fetched('staging');

let combined = main;
for (const name of branches) {
  const tip = fetched(name) ?? stop(`GitHub has no branch ${name}; push it first.`);
  const merge = tryGit('merge-tree', '--write-tree', '--name-only', combined, tip);
  if (merge.status !== 0) stop(`${name} does not merge cleanly:\n${merge.stdout || merge.stderr}`);
  const tree = merge.stdout.split('\n')[0];
  combined = git('commit-tree', tree, '-p', combined, '-p', tip, '-m', `staging: with ${name}`);
}

const what = branches.length ? branches.join(' + ') : 'main';
const parents = [previous, combined].filter(commit => commit !== null);
const commit = git(
  'commit-tree',
  `${combined}^{tree}`,
  ...parents.flatMap(parent => ['-p', parent]),
  '-m',
  `staging: ${what}`
);

const short = git('rev-parse', '--short', commit);
if (dryRun) {
  console.log(`staging would be ${what} on main, as ${short}; nothing was pushed.`);
} else {
  git('push', '--quiet', remote, `${commit}:refs/heads/staging`);
  console.log(
    `✓ staging is ${what} on main, as ${short}. The label on the page shows when it is up.`
  );
}
