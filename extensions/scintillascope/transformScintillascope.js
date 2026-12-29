/**
 * Scintillascope (the scintillascope extension): a code block marked
 * `scintillascope` becomes a painting that keeps painting itself, filling its page.
 *
 * What it reads: the block (its notation is in SYNTAX.md, beside this file), and
 * the swatch and sprite sheets the block names, which are among the book's images.
 *
 * What it writes: in place of the block, div.scintillascope, holding
 * - img, a still of the painting some seconds in, which is all that shows where
 *   scripts don't run and in print;
 * - div.scintillascope-data, hidden: the definition, the colours around each
 *   oscillator's ring, and the step the still reached, for player.js to carry on;
 * - div.scintillascope-sheets, hidden, only with sprites: an img for each sheet,
 *   linked from the chapter, its data-sheet the name the block gives it.
 * and the class scintillascope-page on the body. The painting covers the whole
 * page, so a heading beside it in the source names the chapter without being seen.
 *
 * When the block has mistakes, div.scintillascope-problems lists them all in
 * place of the painting. The painting needs a fixed-layout book, and a page
 * holds one: a second block on a page stays as code, with a note.
 *
 * Uses the globals ScintillascopeParse and Scintillascope (parse.js, engine.js).
 *
 * @param {Document} document - the chapter's rendered DOM (HTML)
 * @param {string} idref - spine item id, for where the chapter is in the book
 * @param {object} [ctx] - transform context: viewport, manifest, readManifestDataURL
 * @returns {Promise<Document>} the transformed document
 */
async function transformDOM(document, idref, ctx) {
  const blocks = [...document.querySelectorAll('pre.scintillascope, pre:has(> code.language-scintillascope)')];
  for (const [index, pre] of blocks.entries()) {
    if (index > 0) {
      const note = document.createElement('p');
      note.className = 'scintillascope-note';
      note.textContent = 'Only one scintillascope fits on a page; this one stays as code.';
      pre.before(note);
      continue;
    }
    const { def, problems } = ScintillascopeParse.parse(pre.textContent);
    const found = problems.map(p => (p.line ? `Line ${p.line}: ` : '') + p.message);
    if (!ctx || !ctx.viewport) found.push('A scintillascope needs a fixed-layout book.');
    const images = {};
    if (!found.length) {
      const names = new Set([def.swatch, ...def.brushes.flatMap(b => b.sheet || [])]);
      for (const name of names) {
        try {
          images[name] = await load(await ctx.readManifestDataURL(name));
        } catch {
          found.push(`There is no picture ${name} in the book, or it can't be read.`);
        }
      }
    }
    if (found.length) {
      pre.replaceWith(problemList(document, def.title, found));
      continue;
    }
    const chapter = (ctx.manifest || []).find(item => item.id === idref);
    const { [def.swatch]: swatch } = images;
    pre.replaceWith(painted(document, def, swatch, images, ctx.viewport, chapter ? chapter.href : ''));
    document.body.classList.add('scintillascope-page');
  }
  return document;
}

async function load(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

/** A book file's address as seen from a chapter; both are relative to the OPF. */
function relative(chapter, href) {
  const from = chapter.split('/').slice(0, -1);
  const to = href.split('/');
  while (from.length && to.length > 1 && from[0] === to[0]) [from, to].forEach(path => path.shift());
  return '../'.repeat(from.length) + to.join('/');
}

function pixels(image) {
  const canvas = globalThis.document.createElement('canvas');
  Object.assign(canvas, { width: image.naturalWidth, height: image.naturalHeight });
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

function painted(document, def, swatch, images, { width, height }, chapter) {
  const { Painting, sampleRing, pack } = Scintillascope;
  const read = pixels(swatch);
  const rings = Object.fromEntries(def.oscillators.map(o => [o.name, sampleRing(read, o)]));
  const painting = new Painting(def, rings, images);
  const canvas = globalThis.document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const context = canvas.getContext('2d');
  painting.clear(context, width, height);
  painting.paint(context, width, height, Math.round(def.still * def.marks));

  const root = document.createElement('div');
  root.className = 'scintillascope';
  // The painting's positions are physical ones, whatever way the book reads.
  root.setAttribute('dir', 'ltr');
  root.setAttribute('style', `width:${width}px;height:${height}px;background:${def.background}`);
  const still = document.createElement('img');
  still.setAttribute('src', canvas.toDataURL('image/jpeg', 0.85));
  still.setAttribute('alt', def.title);
  still.setAttribute('width', width);
  still.setAttribute('height', height);
  const held = document.createElement('div');
  held.className = 'scintillascope-data';
  held.setAttribute('hidden', 'hidden');
  const packed = Object.fromEntries(Object.entries(rings).map(([name, bytes]) => [name, pack(bytes)]));
  held.textContent = JSON.stringify({ def, rings: packed, step: painting.step });
  root.append(still, held);
  const sheets = new Set(def.brushes.flatMap(b => b.sheet || []));
  if (sheets.size) {
    const holder = document.createElement('div');
    holder.className = 'scintillascope-sheets';
    holder.setAttribute('hidden', 'hidden');
    for (const name of sheets) {
      const sheet = document.createElement('img');
      sheet.setAttribute('src', relative(chapter, name));
      sheet.setAttribute('alt', '');
      sheet.setAttribute('data-sheet', name);
      holder.append(sheet);
    }
    root.append(holder);
  }
  return root;
}

function problemList(document, title, problems) {
  const root = document.createElement('div');
  root.className = 'scintillascope-problems';
  const intro = document.createElement('p');
  intro.textContent = `${title || 'This scintillascope'} can't be shown yet:`;
  const list = document.createElement('ul');
  for (const problem of problems) {
    const item = document.createElement('li');
    item.textContent = problem;
    list.append(item);
  }
  root.append(intro, list);
  return root;
}
