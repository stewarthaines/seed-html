/**
 * LCD games (the lcd extension): a code block marked `lcd` becomes a playable
 * game in the style of the 1980s pocket LCD games, filling its page.
 *
 * What it reads: the block (its notation is in SYNTAX.md, beside this file) and
 * the drawing the block's `picture:` setting names, an SVG among the book's
 * images (`Images/peak-load.svg`), in which every shape has a name.
 *
 * What it writes: in place of the block, div.lcd-game, holding
 * - the drawing, with the shapes OPENING names lit, which is all that shows
 *   where scripts don't run;
 * - p[role=status], the game's message;
 * - div.lcd-data, hidden: the rules as JSON, for engine.js and player.js.
 * and the class lcd-page on the body. The game covers the whole page, so a
 * heading beside it in the source names the chapter without being seen.
 *
 * When the block or the drawing has mistakes, div.lcd-problems lists them all in
 * place of the game, each with its line in the block or the shape's name.
 *
 * The game needs a fixed-layout book, and a page holds one. A second block on a
 * page stays as code, with a note.
 *
 * Uses the globals LcdParse, LcdDrawing and LcdGame (parse.js, drawing.js and
 * engine.js).
 *
 * @param {Document} document - the chapter's rendered DOM (HTML)
 * @param {string} idref - spine item id; the best score is kept under it
 * @param {object} [ctx] - transform context: viewport, identifier, readManifestText
 * @returns {Promise<Document>} the transformed document
 */
async function transformDOM(document, idref, ctx) {
  const blocks = [...document.querySelectorAll('pre.lcd, pre:has(> code.language-lcd)')];
  for (const [index, pre] of blocks.entries()) {
    if (index > 0) {
      const note = document.createElement('p');
      note.className = 'lcd-note';
      note.textContent = 'Only one LCD game fits on a page; this one stays as code.';
      pre.before(note);
      continue;
    }
    const made = await makeGame(pre.textContent, idref, ctx);
    pre.replaceWith(made.problems.length ? problemList(document, made) : gamePage(document, made, ctx));
    if (!made.problems.length) document.body.classList.add('lcd-page');
  }
  return document;
}

async function makeGame(text, idref, ctx) {
  const { def, problems } = LcdParse.parse(text);
  const found = problems.map(p => (p.line ? `Line ${p.line}: ` : '') + p.message);
  const out = { title: def.title, problems: found };
  if (!ctx || !ctx.viewport) found.push('An LCD game needs a fixed-layout book.');
  // Without a sound definition there is nothing to compare the drawing with.
  if (problems.length) return out;
  found.push(...LcdGame.unplayable(def));
  if (!def.picture) {
    found.push('The settings need a picture, such as "picture: Images/game.svg".');
    return out;
  }
  let svg = null;
  try {
    svg = await ctx.readManifestText(def.picture);
  } catch {
    found.push(`There is no picture ${def.picture} in the book.`);
    return out;
  }
  const drawing = LcdDrawing.prepare(svg, def.opening);
  found.push(...drawing.problems);
  if (!drawing.shapes) return out;
  const names = LcdParse.compare(def, drawing.shapes);
  const each = list => list.map(name => name || '(no name)').join(', ');
  if (names.missing.length) found.push(`The drawing is missing these shapes: ${each(names.missing)}.`);
  if (names.unused.length) found.push(`The drawing has shapes the game never uses: ${each(names.unused)}.`);
  const buttons = LcdParse.controls(def).filter(name => !drawing.buttons.includes(name));
  if (buttons.length) found.push(`The drawing's "case" layer is missing these buttons: ${each(buttons.map(name => `press-${name}`))}.`);
  const lost = names.opening.filter(name => !names.missing.includes(name));
  if (lost.length) found.push(`OPENING names shapes that aren't in the drawing: ${each(lost)}.`);
  const data = { book: ctx.identifier, game: idref, def, digits: drawing.digits, turns: drawing.turns };
  return { ...out, svg: drawing.svg, data, ready: def.ready };
}

function gamePage(document, { title, svg, data, ready }, ctx) {
  const root = document.createElement('div');
  root.className = 'lcd-game';
  // The drawing's positions are physical ones, whatever way the book reads.
  root.setAttribute('dir', 'ltr');
  root.setAttribute('style', `width:${ctx.viewport.width}px;height:${ctx.viewport.height}px`);
  const picture = document.importNode(svg, true);
  picture.setAttribute('role', 'img');
  picture.setAttribute('aria-label', title);
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.textContent = ready;
  const held = document.createElement('div');
  held.className = 'lcd-data';
  held.setAttribute('hidden', 'hidden');
  held.textContent = JSON.stringify(data);
  root.append(picture, status, held);
  return root;
}

function problemList(document, { title, problems }) {
  const root = document.createElement('div');
  root.className = 'lcd-problems';
  const intro = document.createElement('p');
  intro.textContent = `${title || 'This LCD game'} can't be shown yet:`;
  const list = document.createElement('ul');
  for (const problem of problems) {
    const item = document.createElement('li');
    item.textContent = problem;
    list.append(item);
  }
  root.append(intro, list);
  return root;
}
