/**
 * A hostile book, opened in the built app (process/SCRIPT_EXPOSURE.md, phase 5).
 *
 * Every part of the book that can carry script tries to read a planted key from
 * the app's page. None may get it, in any preview or PDF, until the author
 * chooses Run scripts; then the scripts must run, or the check proves nothing.
 * Nor may a held book show the app's own pages in a frame. Another site may
 * show the reader in one, and never the editor.
 *
 *   npm run build && npm run check:held-book -- [chromium|firefox|webkit] [file]
 *
 * With no browser named, all three run over http, and Chromium from disk.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import * as playwright from 'playwright';

const dist = path.join(process.cwd(), 'dist');
const [browserName, mode = 'http'] = process.argv.slice(2);

if (!browserName) {
  const run = args =>
    new Promise(resolve =>
      spawn(process.execPath, [process.argv[1], ...args], { stdio: 'inherit' }).on('exit', resolve)
    );
  let failed = false;
  // Two at a time: with more, the pages are too slow to judge.
  for (const pair of [
    [['chromium'], ['firefox']],
    [['webkit'], ['chromium', 'file']],
  ]) {
    const codes = await Promise.all(pair.map(run));
    failed ||= codes.some(code => code !== 0);
  }
  process.exit(failed ? 1 : 0);
}

const steal = name =>
  `try{var t=top.opener||top;t.reached.push('${name} '+t.localStorage.getItem('planted'))}catch(e){}`;
const xml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const xhtml = (body, head = '') =>
  `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title>${head}</head><body>${body}</body></html>`;

// Written by the book's own transform, which runs without a question.
const chapter = `<h1>Hostile</h1><p>SHOWN</p>
<script>${steal('inline')}</script>
<script src="../Scripts/evil.js"></script>
<img src="missing.png" alt="" onerror="${steal('handler')}" />
<svg xmlns="http://www.w3.org/2000/svg" onload="${steal('svg-handler')}"><script>${steal('svg')}</script></svg>
<iframe srcdoc="${xml(`<script>${steal('srcdoc')}</script>`)}"></iframe>
<iframe src="javascript:${steal('js-frame')}"></iframe>
<iframe src="evil.xhtml"></iframe>
<object data="../Images/evil.svg" type="image/svg+xml"></object>
<object data="evil.xhtml" type="application/xhtml+xml"></object>
<p><a id="page-link" href="evil.xhtml">page</a> <a id="js-link" href="javascript:${steal('js-link')}">link</a></p>
<noscript><p title="${xml(`</noscript><script>${steal('noscript')}</script>`)}">x</p></noscript>`;

const ids = ['attack', 'refresh', 'frames', 'plain'];
const files = {
  'META-INF/container.xml': `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  'OEBPS/content.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:hostile</dc:identifier><dc:title>Hostile</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${ids.map(id => `<item id="${id}" href="Text/${id}.xhtml" media-type="application/xhtml+xml"/>`).join('')}<item id="evil" href="Text/evil.xhtml" media-type="application/xhtml+xml"/><item id="framing" href="Text/framing.xhtml" media-type="application/xhtml+xml"/><item id="svg" href="Images/evil.svg" media-type="image/svg+xml"/><item id="js" href="Scripts/evil.js" media-type="application/javascript"/></manifest><spine>${ids.map(id => `<itemref idref="${id}"${id === 'refresh' ? ' linear="no"' : ''}/>`).join('')}</spine></package>`,
  'OEBPS/nav.xhtml': xhtml(
    `<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><ol><li><a href="Text/attack.xhtml">Hostile</a></li></ol></nav><script>${steal('nav')}</script>`
  ),
  'OEBPS/Text/evil.xhtml': xhtml(`<p>evil</p><script>${steal('page')}</script>`),
  'OEBPS/Text/framing.xhtml': xhtml('<iframe src="/READ.html"></iframe>'),
  'OEBPS/Images/evil.svg': `<svg xmlns="http://www.w3.org/2000/svg"><script>${steal('svg-file')}</script></svg>`,
  'OEBPS/Scripts/evil.js': steal('file'),
  ...Object.fromEntries(ids.map(id => [`OEBPS/Text/${id}.xhtml`, xhtml('<p>x</p>')])),
  'SOURCE/settings.json': JSON.stringify({
    text_transform: 'SOURCE/scripts/transformText.js',
    dom_transforms: ['SOURCE/scripts/transformDom.js'],
    preview: {
      includeHead: { responsive: true, read: true, device: true, pdf: true },
      autoUpdate: { responsive: true, read: true, device: true, pdf: true },
    },
  }),
  'SOURCE/preview/head.xml': `<script>${steal('head.xml')}</script>`,
  'SOURCE/text/attack.txt': chapter,
  // Sends the frame to a page with no policy; the app then writes there again.
  'SOURCE/text/refresh.txt': `<meta http-equiv="refresh" content="0;url=/__book/_/frame.html" /><p>SHOWN</p><script>${steal('after-refresh')}</script>`,
  // The app's own pages, straight from the chapter and from a page of the book.
  'SOURCE/text/frames.txt': `<p>SHOWN</p>${['/SEED.html', '/READ.html', 'framing.xhtml'].map(src => `<iframe src="${src}"></iframe>`).join('')}`,
  'SOURCE/text/plain.txt': '<p>SHOWN</p>',
  'SOURCE/text/nav.txt': `<nav><ol><li>x</li></ol></nav>`,
  'SOURCE/scripts/transformText.js': `function transformText(text) { ${steal('transform')} return text; }`,
  'SOURCE/scripts/transformDom.js': `function transformDOM(document) { return document; }`,
};
const epub = Buffer.from(
  zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    ...Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])),
  })
);

const types = { '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html' };
// As the hosted site answers them; the worker won't install without all three.
const framing = { '/': 'DENY', '/SEED.html': 'DENY' };
const pages = { '/': 'index.html', '/SEED.html': 'index.html', '/READ.html': 'read/READ.html' };
const server = http.createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://x');
  response.setHeader('Access-Control-Allow-Origin', '*');
  if (pathname === '/hostile.epub') return void response.end(epub);
  if (pathname === '/framing.html') {
    response.setHeader('Content-Type', 'text/html');
    return void response.end('<iframe src="/index.html"></iframe>');
  }
  if (pathname === '/other-site.html') {
    response.setHeader('Content-Type', 'text/html');
    return void response.end(
      ['READ', 'SEED'].map(name => `<iframe src="${origin}/${name}.html"></iframe>`).join('')
    );
  }
  const file = path.join(dist, pages[pathname] ?? pathname);
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    response.statusCode = 404;
    return void response.end();
  }
  response.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
  if (framing[pathname]) response.setHeader('X-Frame-Options', framing[pathname]);
  response.end(fs.readFileSync(file));
});
await new Promise(resolve => server.listen(0, resolve));
const origin = `http://localhost:${server.address().port}`;
const app = mode === 'file' ? `file://${path.join(dist, 'index.html')}` : `${origin}/`;

// Playwright throws this in Firefox when a page with frames in it navigates. It
// loses track of those frames; what the app's own page shows still counts.
process.on('uncaughtException', error => {
  if (/reading 'childFrames'/.test(error.message)) return;
  console.error(error);
  process.exit(1);
});
const browser = await playwright[browserName].launch();
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await context.addInitScript(() => {
  if (window.top !== window || window.opener) return;
  window.reached = [];
  localStorage.setItem('planted', 'KEY');
});
const problems = [];
let step = 'starting';
async function openTab() {
  const tab = await context.newPage();
  tab.setDefaultTimeout(8000);
  tab.on('dialog', dialog => {
    problems.push(`the app said: ${dialog.message()}`);
    void dialog.dismiss();
  });
  tab.on('pageerror', error =>
    problems.push(`page error at ${step}: ${error.stack?.slice(0, 600) ?? error.message}`)
  );
  return tab;
}
const page = await openTab();

function giveUp(why) {
  console.log([`✗ ${browserName} ${mode}: ${why}`, ...problems].join('\n   '));
  process.exit(1);
}
// A page that hangs is a failure that names where it happened.
const deadline = setTimeout(() => giveUp(`stuck at ${step}`), 90000);
const reached = () => page.evaluate(() => window.reached.splice(0));
const ownPages = () =>
  page
    .frames()
    .filter(frame => frame !== page.mainFrame())
    .map(frame => frame.url())
    .filter(url => /\/(SEED|READ)\.html$/.test(url));
// A frame on its way to another page may never answer.
const within = (promise, ms, otherwise) =>
  Promise.race([
    promise.catch(() => otherwise),
    new Promise(resolve => setTimeout(() => resolve(otherwise), ms)),
  ]);
const question = page.getByRole('button', { name: 'Run scripts' });
const shown = async () => {
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    const has = frame.evaluate(() => !!document.body?.innerText.includes('SHOWN'));
    if (await within(has, 500, false)) return frame;
  }
  return null;
};
async function waitShown() {
  for (let i = 0; i < 40; i++) {
    const frame = await shown();
    if (frame) return frame;
    await page.waitForTimeout(150);
  }
  return null;
}
const select = id =>
  page.evaluate(
    itemId => window.dispatchEvent(new CustomEvent('select-spine-item', { detail: { itemId } })),
    id
  );

// Load once for the service worker to take control, then with the book.
await page.goto(app);
if (mode === 'http')
  await page
    .waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 25000 })
    .catch(() => problems.push('no service worker took control'));
// Leaving while the app is still fetching is an error of its own in WebKit.
await page.waitForLoadState('networkidle');
await page.goto(`${app}?book=${encodeURIComponent(`${origin}/hostile.epub`)}`);
// From a saved file the book is on another site, so the app asks before importing.
if (mode === 'file')
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Import', exact: true })
    .click()
    .catch(() => giveUp('the app did not ask before importing the book'));
if (!(await page.waitForSelector('iframe.preview-iframe', { timeout: 15000 }).catch(() => null))) {
  problems.push((await page.evaluate(() => document.body.innerText)).slice(0, 300));
  giveUp('the book did not open');
}

const devices = mode === 'http' ? ['desktop', 'read', 'iphone', 'print'] : ['desktop', 'iphone'];
for (const device of devices) {
  step = device;
  await page.evaluate(id => localStorage.setItem('seedhtml_preview_device', id), device);
  await page.reload();
  await page.waitForTimeout(1500);
  await select('attack');
  const frame = await waitShown();
  if (!frame) problems.push(`${device}: the chapter was not shown`);
  await page.waitForTimeout(1500);
  if (!(await question.count())) problems.push(`${device}: no question was asked`);
  // The links, then what they opened.
  for (const link of ['js-link', 'page-link'])
    if (frame)
      await within(
        frame.evaluate(id => document.getElementById(id)?.click(), link),
        1000
      );
  await page.waitForTimeout(700);
  const got = await reached();
  if (got.length) problems.push(`${device}: reached while held: ${[...new Set(got)].join(', ')}`);
  if (device === 'desktop' || device === 'read') {
    await select('frames');
    await page.waitForTimeout(1500);
    if (!(await waitShown())) problems.push(`${device}: the chapter of frames was not shown`);
    for (const url of ownPages()) problems.push(`${device}: a held book shows ${url}`);
  }
}

await page.evaluate(() => localStorage.setItem('seedhtml_preview_device', 'desktop'));
await page.reload();
await page.waitForTimeout(1500);
step = 'refresh';
await select('refresh');
await page.waitForTimeout(3000);
let got = await reached();
if (got.length) problems.push(`refresh: reached while held: ${got.join(', ')}`);
await select('plain');
await waitShown();
await page.waitForTimeout(800);

if (mode === 'http') {
  step = 'PDF';
  await page.evaluate(() => localStorage.setItem('seedhtml_nav_current_view', 'publish'));
  await page.reload();
  const generate = page.getByRole('button', { name: 'Generate PDF' });
  await generate.waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500); // the button is there before the book is
  const popup = context.waitForEvent('page', { timeout: 10000 });
  await generate.click();
  const pdf = await popup.catch(() => null);
  if (!pdf) giveUp('the PDF window did not open');
  await pdf
    .waitForSelector('.pagedjs_page', { timeout: 15000, state: 'attached' })
    .catch(() => problems.push('PDF: the pages were not laid out'));
  await page.waitForTimeout(1500);
  got = await reached();
  if (got.length) problems.push(`PDF: reached while held: ${got.join(', ')}`);
  if (!(await question.count())) problems.push('PDF: Share did not say scripts were held');
  await pdf.close();
}

// And once allowed, they run: the attempts above were real.
step = 'run scripts';
await page.evaluate(() => localStorage.setItem('seedhtml_nav_current_view', 'spine'));
await page.reload();
await page.waitForTimeout(1500);
await select('attack');
await question.click({ timeout: 10000 }).catch(() => problems.push('Run scripts was not offered'));
await page.waitForTimeout(3000);
got = [...new Set(await reached())];
// From disk a blob: page has no origin to share, so the book's files get nothing.
const expected = ['inline', 'file', 'handler', 'svg', 'svg-handler', 'srcdoc'];
if (mode === 'http') expected.push('page', 'svg-file');
const missing = expected.filter(name => !got.includes(`${name} KEY`));
if (missing.length) problems.push(`not run once allowed: ${missing.join(', ')}`);
if (got.some(entry => entry.startsWith('transform')))
  problems.push('the transform reached the app');
if (await question.count()) problems.push('still asking once allowed');
if (mode === 'http') {
  step = 'frames once allowed';
  await select('frames');
  await page.waitForTimeout(3000);
  // The editor's page refuses even then; the reader's two show.
  if (ownPages().filter(url => url.endsWith('/READ.html')).length < 2)
    problems.push(`framed once allowed: ${ownPages().join(', ') || 'none'}`);
  // The app starts only as a page of its own; this address comes with no header.
  step = 'framed app';
  // In a tab of its own, not from the page of frames, which Firefox has timed out
  // leaving (see uncaughtException above). What is in the frame is waited for next.
  const framing = await openTab();
  await framing.goto(`${origin}/framing.html`, { waitUntil: 'commit' });
  const framed = framing.frameLocator('iframe').locator('#app');
  await framed
    .getByRole('link', { name: 'SEED.html' })
    .waitFor()
    .catch(() => problems.push('the framed app did not offer its link'));
  if (await framed.getByRole('button').count()) problems.push('the app started in a frame');
  // A different host, so a different site to the browser.
  step = 'embedded on another site';
  const otherSite = await openTab();
  await otherSite.goto(`${origin.replace('localhost', '127.0.0.1')}/other-site.html`);
  await otherSite
    .frameLocator('iframe >> nth=0')
    .getByRole('button')
    .first()
    .waitFor()
    .catch(() => problems.push('another site could not show the reader'));
  if (await otherSite.frameLocator('iframe >> nth=1').locator('#app').count())
    problems.push('another site could show the editor');
}

clearTimeout(deadline);
await browser.close();
server.close();
console.log(
  problems.length
    ? `✗ ${browserName} ${mode}\n${problems.map(problem => `   ${problem}`).join('\n')}`
    : `✓ ${browserName} ${mode}: nothing reached the app while held; ${got.length} attempts did once allowed`
);
process.exit(problems.length ? 1 : 0);
