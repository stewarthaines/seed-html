#!/usr/bin/env node
/**
 * Golden-output harness for the abc2svg extension's DOM transform
 * (process/ABC2SVG_TRANSFORM_MODERNISE.md). Renders every fixture through the
 * transform and its engine, as they stand at a git commit or in the working
 * tree, and compares the output byte for byte, console messages included.
 *
 *   node scripts/abc2svg-golden.mjs record [--ref <commit>]   baseline (default HEAD)
 *   node scripts/abc2svg-golden.mjs check                     working tree vs baseline
 *   node scripts/abc2svg-golden.mjs render <fixture> [<ctx>]  one fixture, JSON on stdout
 *
 * Fixtures are Djot chapters holding ```abc2svg blocks:
 *   src/lib/transform/test/fixtures/abc2svg/*.txt   synthetic cases, committed
 *   .golden/abc2svg/fixtures/*.txt                  scores from real books, never committed
 * Baselines go to .golden/abc2svg/baseline/ (gitignored). Each fixture renders
 * in three contexts: the score player installed, no player, and no ctx.
 *
 * Rendering runs in a child process with a time limit, so an engraving that
 * never ends (abc2svg's line-breaking loop) fails the run instead of hanging it.
 * Djot is always taken from the working tree: it is not what is under test.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const EXT = 'extensions/abc2svg+jsyaml';
const SYNTHETIC = join(ROOT, 'src/lib/transform/test/fixtures/abc2svg');
const PRIVATE = join(ROOT, '.golden/abc2svg/fixtures');
const BASELINE = join(ROOT, '.golden/abc2svg/baseline');
const RUN_LIMIT_MS = 120_000;

export const CONTEXTS = {
  player: { manifest: [{ id: 'sp', href: 'Scripts/score-player.js' }] },
  'no-player': { manifest: [] },
  'no-ctx': undefined,
};

/** A file of the extension, from a git commit or (ref null) the working tree. */
function extFile(ref, name) {
  const path = `${EXT}/${name}`;
  if (!ref) return readFileSync(join(ROOT, path), 'utf8');
  return execFileSync('git', ['show', `${ref}:${path}`], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function fixtures() {
  const list = [];
  for (const [dir, kind] of [
    [SYNTHETIC, 'synthetic'],
    [PRIVATE, 'private'],
  ]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).sort()) {
      if (f.endsWith('.txt'))
        list.push({ name: `${kind}-${basename(f, '.txt')}`, path: join(dir, f) });
    }
  }
  return list;
}

/** Load the extension (at ref) into a fresh jsdom window: engine globals,
 *  the transform, and Djot to turn a fixture chapter into HTML. */
async function loadEngine(ref) {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
    runScripts: 'outside-only',
  });
  const win = dom.window;
  const meta = JSON.parse(extFile(ref, 'extension.json'));
  for (const script of meta.scripts) win.eval(extFile(ref, script));
  win.eval(
    `window.__transform = (function () {\n${extFile(ref, 'transformABC.js')}\nreturn transformDOM;\n})();`
  );
  win.eval(readFileSync(join(ROOT, 'extensions/djot/djot.js'), 'utf8'));
  win.eval(
    `window.__djot = (function (djot) {\n${readFileSync(join(ROOT, 'extensions/djot/transformDjot.js'), 'utf8')}\nreturn transformText;\n})(window.djot);`
  );
  return win;
}

/** Render one fixture in one context: { html, console }. */
function renderIn(win, source, ctxName) {
  const messages = [];
  const capture =
    level =>
    (...args) =>
      messages.push(`${level}: ${args.map(String).join(' ')}`);
  win.console.warn = capture('warn');
  win.console.error = capture('error');
  win.console.log = capture('log');
  const doc = new win.DOMParser().parseFromString(
    `<html><body>${win.__djot(source)}</body></html>`,
    'text/html'
  );
  const ctx = CONTEXTS[ctxName];
  win.__transform(doc, 'chapter', ctx === undefined ? undefined : JSON.parse(JSON.stringify(ctx)));
  return { html: doc.body.innerHTML, console: messages.join('\n') };
}

/** Worker: render every fixture (or one) at ref, as JSON on stdout. */
async function worker(ref, only, onlyCtx) {
  const win = await loadEngine(ref);
  const out = {};
  const list = only ? [{ name: basename(only, '.txt'), path: only }] : fixtures();
  for (const f of list) {
    const source = readFileSync(f.path, 'utf8');
    for (const ctxName of onlyCtx ? [onlyCtx] : Object.keys(CONTEXTS)) {
      out[`${f.name}.${ctxName}`] = renderIn(win, source, ctxName);
    }
  }
  process.stdout.write(JSON.stringify(out));
}

/** Run a worker in a child process with a time limit. */
function runWorker(args) {
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--worker', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: RUN_LIMIT_MS,
    maxBuffer: 512 * 1024 * 1024,
  });
  if (r.error && r.error.code === 'ETIMEDOUT') {
    throw new Error(
      `rendering did not finish within ${RUN_LIMIT_MS / 1000} s (an engraving that never ends?)`
    );
  }
  if (r.status !== 0) throw new Error(`rendering failed:\n${r.stderr}`);
  return JSON.parse(r.stdout);
}

function firstDifference(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const at = s => JSON.stringify(s.slice(Math.max(0, i - 60), i + 60));
  return `at ${i}:\n      was ${at(a)}\n      now ${at(b)}`;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === '--worker') {
    const [ref, only, onlyCtx] = rest;
    return worker(ref === 'WORKTREE' ? null : ref, only || null, onlyCtx || null);
  }
  if (cmd === 'render') {
    const [fixture, ctxName = 'player'] = rest;
    process.stdout.write(JSON.stringify(runWorker(['WORKTREE', fixture, ctxName])));
    return;
  }
  if (cmd === 'record') {
    const i = rest.indexOf('--ref');
    const ref = i >= 0 ? rest[i + 1] : 'HEAD';
    const sha = execFileSync('git', ['rev-parse', '--short', ref], {
      cwd: ROOT,
      encoding: 'utf8',
    }).trim();
    const out = runWorker([sha]);
    mkdirSync(BASELINE, { recursive: true });
    for (const [key, r] of Object.entries(out)) {
      writeFileSync(join(BASELINE, `${key}.html`), r.html);
      writeFileSync(join(BASELINE, `${key}.console.txt`), r.console);
    }
    writeFileSync(join(BASELINE, 'REF'), `${sha}\n`);
    console.log(`Recorded ${Object.keys(out).length} renders at ${sha} in ${BASELINE}`);
    return;
  }
  if (cmd === 'check') {
    if (!existsSync(join(BASELINE, 'REF'))) throw new Error('No baseline: run `record` first.');
    const ref = readFileSync(join(BASELINE, 'REF'), 'utf8').trim();
    const out = runWorker(['WORKTREE']);
    let differ = 0;
    let missing = 0;
    for (const [key, r] of Object.entries(out)) {
      const htmlPath = join(BASELINE, `${key}.html`);
      if (!existsSync(htmlPath)) {
        missing++;
        console.log(`  new   ${key} (not in the baseline)`);
        continue;
      }
      const was = readFileSync(htmlPath, 'utf8');
      const wasConsole = readFileSync(join(BASELINE, `${key}.console.txt`), 'utf8');
      if (was !== r.html) {
        differ++;
        console.log(`  DIFF  ${key} markup ${firstDifference(was, r.html)}`);
      }
      if (wasConsole !== r.console) {
        differ++;
        console.log(`  DIFF  ${key} console ${firstDifference(wasConsole, r.console)}`);
      }
    }
    const total = Object.keys(out).length;
    console.log(
      `${total} renders against ${ref}: ${total - missing} compared, ${differ} difference(s), ${missing} new`
    );
    process.exitCode = differ ? 1 : 0;
    return;
  }
  console.log(
    'usage: abc2svg-golden.mjs record [--ref <commit>] | check | render <fixture> [<ctx>]'
  );
  process.exitCode = 2;
}

main().catch(err => {
  console.error(err.message || err);
  process.exitCode = 1;
});
