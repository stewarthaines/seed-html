// The drawing half of check-game.mjs: finds what only a picture can show, in a
// browser. Uses the extension's own transform, so it reports what the book would.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const beside = file => readFileSync(new URL(file, import.meta.url), 'utf8');

async function launch() {
  let playwright = null;
  for (const from of [import.meta.url, `${process.cwd()}/package.json`]) {
    try {
      playwright ??= createRequire(from)('playwright');
    } catch {
      // Not installed there.
    }
  }
  if (!playwright) throw new Error('Looking at a drawing needs Playwright, which is not installed here. Run this from the SEED.html source folder after npm install, or install playwright beside the game.');
  // Playwright's own browser, or else the Chrome that is on the computer.
  return playwright.chromium.launch().catch(() => playwright.chromium.launch({ channel: 'chrome' }));
}

/** Runs in the page: what the transform says of the drawing, and what overlaps. */
async function inspect({ block, drawing }) {
  const box = new DOMParser().parseFromString(drawing, 'image/svg+xml').documentElement.getAttribute('viewBox') || '';
  const [left, top, width, height] = box.trim().split(/[\s,]+/).map(Number);
  const ctx = { viewport: { width: width || 669, height: height || 951 }, identifier: 'check', readManifestText: async () => drawing };
  const made = await globalThis.makeGame(block, 'check', ctx);
  // The drawing was given, so where the book would keep it doesn't matter yet.
  const problems = made.problems.filter(p => !p.startsWith('The settings need a picture'));
  const { def } = globalThis.LcdParse.parse(block);
  const { svg, shapes } = globalThis.LcdDrawing.prepare(drawing, def.opening);
  if (!svg) return { problems, notes: [] };
  const found = [];

  const root = document.createElement('div');
  root.className = 'lcd-game';
  root.style.cssText = `width:${width}px;height:${height}px`;
  root.append(document.importNode(svg, true));
  document.body.className = 'lcd-page';
  document.body.replaceChildren(root);
  const picture = root.firstElementChild;
  const segs = [...picture.querySelectorAll('[data-seg]')];

  // What a linked copy shows is its original, so look there as well.
  const drawn = (el, depth = 0) => {
    const to = el.localName === 'use' && depth < 5 && picture.querySelector(el.getAttribute('href') || el.getAttribute('xlink:href') || 'none');
    return to ? [el, ...drawn(to, depth + 1)] : [el, ...el.querySelectorAll('*')];
  };
  const unfit = new Map();
  for (const el of segs)
    for (const e of drawn(el)) {
      const s = getComputedStyle(e);
      const why = ['text', 'image'].includes(e.localName) ? `Every shape must be a path, but there is ${e.localName} in` : s.fill.includes('url') || s.stroke.includes('url') || s.filter !== 'none' ? 'Every shape must be one flat colour, but there is a gradient, pattern or filter on' : null;
      if (why) unfit.set(why, new Set([...(unfit.get(why) || []), el.dataset.seg]));
    }
  for (const [why, names] of unfit) found.push(`${why} ${[...names].slice(0, 6).join(', ')}${names.size > 6 ? ` and ${names.size - 6} more` : ''}.`);

  // Each shape alone, at a scale that keeps a big page quick; then the case.
  const scale = Math.min(1, 1000 / Math.max(width, height));
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
  const margin = 20; // around the page, to see what hangs off it
  const canvas = Object.assign(document.createElement('canvas'), { width: w + 2 * margin, height: h + 2 * margin });
  const paper = canvas.getContext('2d', { willReadFrequently: true });
  const alone = picture.cloneNode(true);
  alone.setAttribute('width', w + 2 * margin);
  alone.setAttribute('height', h + 2 * margin);
  alone.setAttribute('viewBox', [left - margin / scale, top - margin / scale, width + (2 * margin) / scale, height + (2 * margin) / scale].join(' '));
  const layers = [...alone.children].filter(el => el.localName === 'g');
  const show = (el, on) => el.style.setProperty('display', on ? 'inline' : 'none', 'important');
  const pixels = async () => {
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(alone))}`;
    await image.decode();
    paper.clearRect(0, 0, canvas.width, canvas.height);
    paper.drawImage(image, 0, 0);
    const { data } = paper.getImageData(0, 0, canvas.width, canvas.height);
    const dark = [];
    for (let i = 3; i < data.length; i += 4) if (data[i] >= 128) dark.push((i - 3) / 4);
    return dark;
  };
  for (const layer of layers) show(layer, layer.getAttribute('class') === 'case');
  const covered = new Set(layers.some(l => l.getAttribute('class') === 'case') ? await pixels() : []);
  for (const layer of layers) show(layer, layer.getAttribute('class') === 'lcd');
  const each = [...alone.querySelectorAll('[data-seg]')];
  for (const el of each) show(el, false);
  const owners = new Map();
  const clashes = new Map();
  const [blank, off, behind] = [[], [], []];
  for (const el of each) {
    const name = el.dataset.seg;
    show(el, true);
    const dark = await pixels();
    show(el, false);
    if (!dark.length) blank.push(name);
    const at = i => [i % canvas.width, Math.floor(i / canvas.width)];
    if (dark.some(i => { const [x, y] = at(i); return x < margin || y < margin || x >= margin + w || y >= margin + h; })) off.push(name);
    if (dark.filter(i => covered.has(i)).length > 2) behind.push(name);
    for (const i of dark) {
      for (const other of owners.get(i) || []) {
        const key = `${other} ${name}`;
        const [x, y] = at(i);
        const c = clashes.get(key) || { pair: [other, name], n: 0, x1: x, x2: x, y1: y, y2: y };
        clashes.set(key, { ...c, n: c.n + 1, x1: Math.min(c.x1, x), x2: Math.max(c.x2, x), y1: Math.min(c.y1, y), y2: Math.max(c.y2, y) });
      }
      owners.set(i, [...(owners.get(i) || []), name]);
    }
  }
  const some = names => `${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}`;
  if (blank.length) found.push(`Nothing can be seen of ${some(blank)}. It is empty, or off the page.`);
  if (off.length) found.push(`Partly off the page: ${some(off)}.`);
  if (behind.length) found.push(`Partly hidden by the case: ${some(behind)}. Move the shape inside a screen, or check the hole in the case.`);
  // The same two things usually clash at every place, and need one change.
  const kinds = new Map();
  for (const c of clashes.values()) {
    if (c.n < 3) continue; // edges that touch
    const kind = c.pair.map(name => name.replace(/([a-z])?\d+/g, '$1')).sort().join(' ');
    kinds.set(kind, [...(kinds.get(kind) || []), c]);
  }
  for (const list of kinds.values()) {
    const worst = list.reduce((a, b) => (b.n > a.n ? b : a));
    const size = (a, b) => Math.ceil((b - a + 1) / scale);
    found.push(`${worst.pair.join(' and ')} overlap, by ${size(worst.x1, worst.x2)} across and ${size(worst.y1, worst.y2)} down${list.length > 1 ? `. So do ${list.length - 1} more pairs like them` : ''}.`);
  }
  return { problems: [...problems, ...found], shapes: shapes.length, width, height };
}

/** Checks a drawing against its block; also writes pictures, given where to. */
export async function checkDrawing(block, drawing, pictures) {
  const browser = await launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1.5 });
    await page.setContent(`<!DOCTYPE html><style>${beside('lcd.css')}</style>`);
    for (const file of ['parse.js', 'drawing.js', 'engine.js', 'transformLcd.js']) await page.addScriptTag({ content: beside(file) });
    const result = await page.evaluate(inspect, { block, drawing });
    result.files = [];
    if (pictures && result.shapes) {
      const board = page.locator('.lcd-game');
      await page.setViewportSize({ width: Math.ceil(result.width), height: Math.ceil(result.height) });
      await board.screenshot({ path: `${pictures}-opening.png` });
      await page.addStyleTag({ content: '.lcd-game .lcd > * { opacity: 0.94 !important; }' });
      await board.screenshot({ path: `${pictures}-all.png` });
      result.files.push(`${pictures}-opening.png`, `${pictures}-all.png`);
    }
    return result;
  } finally {
    await browser.close();
  }
}
