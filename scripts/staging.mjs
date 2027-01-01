#!/usr/bin/env node
/**
 * Puts branches on staging: the latest `main` with each branch merged in, as
 * one commit on GitHub's `staging` branch, which Cloudflare then builds.
 *
 *   npm run staging                 main and every open pull request
 *   npm run staging -- claude/some-branch [another-branch]
 *   npm run staging -- main             main alone
 *   npm run staging -- --dry-run …      everything but the push
 *
 * With no branch named, drafts and pull requests from other people's copies of
 * the repository are left out, and so is one that doesn't merge cleanly with
 * those before it. Branches are read from GitHub, so push yours first. Your checkout is not
 * touched. Each commit follows the last one on staging, so nothing is forced.
 * Never merge `staging` itself (docs/CLOUD_WORKFLOW.md).
 */
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const branches = args.filter(arg => arg !== '--dry-run' && arg !== 'main');
if (branches.some(name => name.startsWith('-'))) stop('the only option is --dry-run.');
const everything = args.every(arg => arg === '--dry-run');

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

/**
 * The open pull requests, oldest first. Only from branches of this repository:
 * anyone may open one from a copy, and staging runs what it is given beside the
 * author's books.
 */
function openPullRequests() {
  const repository = git('remote', 'get-url', remote).match(
    /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/
  )?.[1];
  // GitHub answers an address it has just been asked for from a copy up to a
  // minute old, without a pull request opened since; hence `now`.
  const url = `https://api.github.com/repos/${repository}/pulls?state=open&direction=asc&per_page=100&now=${Date.now()}`;
  const { status, stdout } = spawnSync('curl', ['-sfL', '--max-time', '30', url], {
    encoding: 'utf8',
  });
  if (status !== 0) stop('GitHub did not list the pull requests; name the branches instead.');
  return JSON.parse(stdout)
    .filter(pull => !pull.draft && pull.head.repo?.full_name === pull.base.repo.full_name)
    .map(pull => ({ name: pull.head.ref, label: `#${pull.number}` }));
}

const wanted = everything ? openPullRequests() : branches.map(name => ({ name, label: name }));
const included = [];

let combined = main;
for (const { name, label } of wanted) {
  const tip = fetched(name) ?? stop(`GitHub has no branch ${name}; push it first.`);
  const merge = tryGit('merge-tree', '--write-tree', '--name-only', combined, tip);
  if (merge.status !== 0) {
    const files = merge.stdout || merge.stderr;
    if (!everything) stop(`${name} does not merge cleanly:\n${files}`);
    console.warn(`! ${label} (${name}) is left out, as it does not merge cleanly:\n${files}`);
    continue;
  }
  included.push(label);
  const tree = merge.stdout.split('\n')[0];
  combined = git('commit-tree', tree, '-p', combined, '-p', tip, '-m', `staging: with ${name}`);
}

const what = included.length ? included.join(' + ') : 'main';
const parents = [previous, combined].filter(commit => commit !== null);
const commit = git(
  'commit-tree',
  `${combined}^{tree}`,
  ...parents.flatMap(parent => ['-p', parent]),
  '-m',
  `staging: ${what}`
);

const short = git('rev-parse', '--short', commit);
const shows = ref => git('log', '-1', '--format=%T %s', ref);
if (previous && shows(previous) === shows(commit)) {
  console.log(`✓ staging is already ${what} on the latest main.`);
} else if (dryRun) {
  console.log(`staging would be ${what} on main, as ${short}; nothing was pushed.`);
} else {
  git('push', '--quiet', remote, `${commit}:refs/heads/staging`);
  console.log(
    `✓ staging is ${what} on main, as ${short}. The label on the page shows when it is up.`
  );
}
