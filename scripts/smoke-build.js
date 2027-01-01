import { chromium } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';
import * as http from 'http';
import * as zlib from 'zlib';
import { pathToFileURL } from 'url';

/**
 * Build-boot smoke test.
 *
 * Unit tests run against source in happy-dom; nothing exercises the actual
 * single-file build artifact. This script boots the built `dist/index.html` in a
 * real Chromium — over HTTP and over file:// — and asserts the app mounts with no
 * uncaught errors. It is the safety net for build-toolchain upgrades (Vite /
 * Rollup / vite-plugin-singlefile), where a regression (e.g. an over-aggressive
 * treeshake) passes every unit test but produces a blank page.
 *
 * Usage: npm run smoke   (build first: `npm run build`)
 */

const distDir = path.resolve(process.cwd(), 'dist');
const indexPath = path.join(distDir, 'index.html');
const PORT = 4178;
const MOUNT_TIMEOUT_MS = 20000;

// Size budget for the embeddable single file (process/ICON_CSS_SIZE_REDUCTION.md).
// Raise this DELIBERATELY (with a changelog-worthy reason), never to silence the
// failure. Raised 1010→1040 on 2026-07-17: the READ.html reader swap, the Package
// as READ.html / SEED.html exports, and the About outputs diagram grew the build
// to ~1027KB (the breach accumulated while smoke wasn't being run per-commit).
// Raised 1040→1060 on 2026-07-23: v0.13's screen reader announcement preview
// (panel, caption overlay, spoken vocabulary) shipped at ~1050KB — another
// breach that accumulated unnoticed; the agent-bridge button adds ~0.5KB more.
// Raised 1060→1075 on 2026-07-24: the READ.html device preview (toolbar
// controls, pager, wrapper builder, page-restore) lands at ~1062KB. The
// foliate renderer itself is dist/foliate/ assets, not inlined.
// Raised 1075→1175 on 2026-08-03: another unnoticed accumulation — v0.16's
// split preview, translation editions and Source tree grew the build to
// ~1148KB — plus ~14KB now that the agent-bridge loader and write-review
// dialog ship in every bundle behind the runtime localhost gate (the module
// itself stays external; see the canary below).
// Raised 1175→1375 on 2026-12-22: smoke wasn't in validate, so every release
// from 0.24.0 (1265KB) to 0.35.0 (1361KB) shipped over budget unnoticed; see
// sizes.app in metrics.jsonl. Validate now runs build + smoke before a merge,
// and the growth is to be looked at separately.
// Raised 1375→1400 on 2026-12-27 for holding a received book's scripts
// (process/SCRIPT_EXPOSURE.md), 11KB.
const SIZE_BUDGET_KB = 1400;

// Console errors that are noise, not boot failures.
const IGNORED_CONSOLE = [/favicon\.ico/i, /Failed to load resource.*favicon/i];

function fail(msg) {
  console.error(`\n❌ smoke: ${msg}`);
  process.exit(1);
}

if (!fs.existsSync(indexPath)) {
  fail(`no build found at ${indexPath}. Run \`npm run build\` first.`);
}

/**
 * Serve the built app: real dist/ files when they exist (sw.js, locales/,
 * extensions/ — so the sidecars behave as deployed), index.html for app routes.
 */
function startServer() {
  const html = fs.readFileSync(indexPath);
  const server = http.createServer((req, res) => {
    if (req.url && /favicon\.ico$/.test(req.url)) {
      res.writeHead(404);
      res.end();
      return;
    }
    const rel = (req.url || '/').split('?')[0].replace(/^\//, '');
    const target = path.join(distDir, rel);
    if (rel && target.startsWith(distDir + path.sep) && fs.existsSync(target)) {
      const stat = fs.statSync(target);
      if (stat.isFile()) {
        const type = /\.json$/.test(target)
          ? 'application/json'
          : /\.js$/.test(target)
            ? 'application/javascript'
            : 'text/html; charset=utf-8';
        res.writeHead(200, { 'Content-Type': type });
        res.end(fs.readFileSync(target));
        return;
      }
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  return new Promise(resolve => server.listen(PORT, () => resolve(server)));
}

/** Static assertions on the build artifacts themselves (no browser needed). */
function artifactChecks() {
  const problems = [];
  const html = fs.readFileSync(indexPath, 'utf8');

  // Size budget: the single file is embedded in every published EPUB, so growth
  // is a product cost — make it visible in every smoke run.
  const sizeKB = Buffer.byteLength(html) / 1024;
  const gzipKB = zlib.gzipSync(html).length / 1024;
  console.log(
    `• [artifact] dist/index.html ${sizeKB.toFixed(1)}KB (gzip ${gzipKB.toFixed(1)}KB), budget ${SIZE_BUDGET_KB}KB`
  );
  if (sizeKB > SIZE_BUDGET_KB) {
    problems.push(
      `[artifact] dist/index.html is ${sizeKB.toFixed(1)}KB — over the ${SIZE_BUDGET_KB}KB budget (raise SIZE_BUDGET_KB deliberately if this growth is intended)`
    );
  }

  // The agent bridge is localhost-only (process/AGENT_BRIDGE.md): the button
  // and loader stub ship in the bundle (runtime hostname gate), but the module
  // itself must stay an EXTERNAL asset at dist/agent-bridge/ — fetched on first
  // click, never inlined. The wire-protocol hello token is the canary: it
  // appears in module.js and nowhere in loader or app code.
  if (html.includes('seed-agent-bridge')) {
    problems.push('[artifact] agent bridge module leaked into the production bundle');
  }
  for (const asset of ['module.js', 'cuelume.js']) {
    if (!fs.existsSync(path.join(distDir, 'agent-bridge', asset))) {
      problems.push(`[artifact] dist/agent-bridge/${asset} missing — the build copy step failed`);
    }
  }

  // The accessible PDF's measuring code works only over http, so it ships beside
  // the app (build-scripts/pdf-measure.js). The canary is an attribute it alone
  // writes (generated-content.ts).
  const measurePath = path.join(distDir, 'pdf', 'measure.js');
  const measureCanary = 'data-seed-generated';
  if (!fs.existsSync(measurePath)) {
    problems.push('[artifact] dist/pdf/measure.js missing');
  } else if (!fs.readFileSync(measurePath, 'utf8').includes(measureCanary)) {
    problems.push(`[artifact] dist/pdf/measure.js does not contain "${measureCanary}"`);
  }
  // The app and its worker must ask for this build's file, by its hash.
  const addresses = [html, fs.readFileSync(path.join(distDir, 'sw.js'), 'utf8')].map(
    text => text.match(/pdf\/measure\.js\?v=[0-9a-f]{12}/)?.[0]
  );
  if (!addresses[0] || addresses[0] !== addresses[1]) {
    problems.push(`[artifact] pdf/measure.js is asked for as ${addresses.join(' and ')}`);
  }
  if (html.includes(measureCanary)) {
    problems.push('[artifact] the PDF measuring code leaked into the app');
  }

  // The i18n anchor must survive the single-file inlining: it is the injection
  // target for localized SEED.html embedding (see vite.config.ts i18n-inline-anchor).
  if (
    !/window\.__SEEDHTML_I18N_BUNDLE__\s*=\s*(?:null|'data:application\/zip;base64,)/.test(html)
  ) {
    problems.push('[artifact] dist/index.html is missing the __SEEDHTML_I18N_BUNDLE__ anchor');
  }

  // The Package-as-SEED.html payload slot must survive the build exactly once
  // (see process/SEED_HTML_PACKAGE.md — the export string-splits on this marker).
  const slot = '<script type="application/epub+zip;base64" id="seedhtml-payload"></' + 'script>';
  const slotCount = html.split(slot).length - 1;
  if (slotCount !== 1) {
    problems.push(
      `[artifact] dist/index.html contains ${slotCount} seedhtml-payload slots (expected exactly 1)`
    );
  }

  // The locales sidecar is only present after `npm run build:locales` (part of
  // build:plugins); when present it must be well-formed.
  const manifestPath = path.join(distDir, 'locales', 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (!Array.isArray(manifest.locales)) {
        problems.push('[artifact] dist/locales/manifest.json has no locales array');
      }
      for (const entry of manifest.locales || []) {
        if (!fs.existsSync(path.join(distDir, 'locales', entry.file))) {
          problems.push(`[artifact] manifest lists locales/${entry.file} but the file is missing`);
        }
      }
      console.log(`✓ [artifact] locales sidecar: ${manifest.locales.length} locale(s)`);
    } catch (e) {
      problems.push(`[artifact] dist/locales/manifest.json unreadable: ${e.message}`);
    }
  } else {
    console.log('• [artifact] no locales sidecar (run `npm run build:locales` to include it)');
  }

  if (problems.length === 0) console.log('✓ [artifact] i18n anchor present');
  return problems;
}

/**
 * Load `url` in a fresh page and assert the app mounts without uncaught errors.
 * Returns a list of problems (empty = pass).
 */
async function bootCheck(browser, url, label) {
  const problems = [];
  const context = await browser.newContext();
  const page = await context.newPage();

  page.on('pageerror', err => problems.push(`[${label}] uncaught: ${err.message}`));
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (IGNORED_CONSOLE.some(re => re.test(text))) return;
    problems.push(`[${label}] console.error: ${text}`);
  });

  try {
    await page.goto(url, { waitUntil: 'load', timeout: MOUNT_TIMEOUT_MS });
    // App is mounted once #app has rendered at least one child element.
    await page.waitForFunction(
      () => {
        const app = document.getElementById('app');
        return !!app && app.childElementCount > 0;
      },
      { timeout: MOUNT_TIMEOUT_MS }
    );
    console.log(`✓ [${label}] app mounted`);
  } catch (e) {
    problems.push(`[${label}] app did not mount: ${e instanceof Error ? e.message : e}`);
  }

  await context.close();
  return problems;
}

/** Launch Chromium, falling back to the system Chrome if no browser is downloaded. */
async function launchBrowser() {
  try {
    return await chromium.launch();
  } catch (e) {
    if (e instanceof Error && /Executable doesn't exist/.test(e.message)) {
      console.log('• Playwright browser not installed; using system Chrome (channel: chrome)');
      return await chromium.launch({ channel: 'chrome' });
    }
    throw e;
  }
}

const server = await startServer();
const browser = await launchBrowser();
const problems = [];

problems.push(...artifactChecks());

try {
  problems.push(...(await bootCheck(browser, `http://localhost:${PORT}/`, 'http')));
  problems.push(...(await bootCheck(browser, pathToFileURL(indexPath).href, 'file')));
} finally {
  await browser.close();
  server.close();
}

if (problems.length > 0) {
  console.error('\nProblems:');
  for (const p of problems) console.error(`  - ${p}`);
  fail(`${problems.length} problem(s) booting the built single-file.`);
}

console.log('\n✅ smoke: built single-file boots over http and file://');
