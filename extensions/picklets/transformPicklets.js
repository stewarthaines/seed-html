/**
 * Draws each `picklet` code block as a page of layered pictures.
 *
 * The notation is read by picklet-notation.js. A block becomes
 *
 *   <div class="picklet" style="width:320px;height:480px">
 *     <img src="../Images/face-2.png" alt="" style="--x0:90;--y0:-11;--r0:7.91;--x1:86;--y1:9;--r1:0;--px:72px;--py:131px" />
 *     …
 *     <a class="picklet-next" href="page3.xhtml" hidden="">Next page</a>
 *   </div>
 *
 * picklets.css works out where each layer is from its numbers, so without
 * scripts the page shows its opening picture. picklets.js moves them, and
 * follows the hidden link when the reader finishes the drag.
 *
 * The page is the book's own size. A picture is named without its folder and
 * ending; with them, too, when two share a name. Lines that can't be read and
 * pictures the book doesn't have are listed over the page, and the rest is
 * drawn.
 */
function transformDOM(document, idref, ctx) {
  const blocks = document.querySelectorAll('pre.picklet, pre:has(code.language-picklet)');
  if (!ctx || blocks.length === 0) return document;

  const chapter = ctx.manifest.find(item => item.id === idref);
  const here = chapter ? chapter.href : `Text/${idref}.xhtml`;
  const next = nextPage(idref, ctx);
  const page = ctx.viewport || { width: 320, height: 480 };

  for (const block of blocks) {
    const picklet = document.createElement('div');
    picklet.className = 'picklet';
    picklet.setAttribute('style', `width:${page.width}px;height:${page.height}px`);
    const notes = [];

    for (const { line, layer, error } of pickletNotation.read(block.textContent)) {
      if (error) notes.push(`Line ${line}: ${error}.`);
      if (!layer) continue;
      const found = findPictures(layer.image, ctx.manifest);
      if (found.length !== 1) {
        notes.push(
          found.length === 0
            ? `Line ${line}: the book has no picture called ${layer.image}.`
            : `Line ${line}: ${found.map(item => item.href).join(' and ')} share the name ${layer.image}.`
        );
        continue;
      }
      const img = document.createElement('img');
      img.setAttribute('src', relative(here, found[0].href));
      img.setAttribute('alt', layer.words || '');
      img.setAttribute('style', numbers(layer));
      picklet.append(img);
    }

    if (next) {
      const link = document.createElement('a');
      link.className = 'picklet-next';
      link.setAttribute('href', relative(here, next.href));
      link.setAttribute('hidden', '');
      link.textContent = 'Next page';
      picklet.append(link);
    }
    if (notes.length > 0) {
      const list = document.createElement('div');
      list.className = 'picklet-notes';
      for (const note of notes) {
        const p = document.createElement('p');
        p.textContent = note;
        list.append(p);
      }
      picklet.append(list);
    }
    block.replaceWith(picklet);
  }
  return document;
}

/** The next page in reading order, or undefined on the last. */
function nextPage(idref, ctx) {
  const at = ctx.spine.findIndex(item => item.idref === idref);
  if (at === -1) return undefined;
  const next = ctx.spine.slice(at + 1).find(item => item.linear !== 'no' && item.linear !== false);
  return next && ctx.manifest.find(item => item.id === next.idref);
}

/** Pictures called `name`: with no ending, with its ending, or by its whole path. */
function findPictures(name, manifest) {
  const pictures = manifest.filter(item => item.mediaType.startsWith('image/'));
  const called = pictures.map(item => {
    const path = decode(item.href);
    const file = path.split('/').pop();
    return { item, names: [path, path.replace(/^Images\//, ''), file, file.replace(/\.[^.]*$/, '')] };
  });
  // The closest match wins, so a full path settles two files of one name.
  for (const i of [0, 1, 2, 3]) {
    const found = called.filter(({ names }) => names[i] === name);
    if (found.length > 0) return found.map(({ item }) => item);
  }
  return [];
}

function decode(href) {
  try {
    return decodeURIComponent(href);
  } catch {
    return href;
  }
}

/** One manifest href as seen from another. */
function relative(from, to) {
  const start = from.split('/').slice(0, -1);
  const end = to.split('/');
  while (start.length > 0 && end.length > 1 && start[0] === end[0]) {
    start.shift();
    end.shift();
  }
  return '../'.repeat(start.length) + end.join('/');
}

/** A layer's numbers, as picklets.css reads them. */
function numbers({ start, end, pivot, faded }) {
  const out = [`--x0:${start.x}`, `--y0:${start.y}`];
  if (start.turn !== undefined) out.push(`--r0:${start.turn}`);
  if (end) {
    out.push(`--x1:${end.x}`, `--y1:${end.y}`);
    if (end.turn !== undefined) out.push(`--r1:${end.turn}`);
  }
  if (pivot) out.push(`--px:${pivot.x}px`, `--py:${pivot.y}px`);
  if (faded !== undefined) out.push(`opacity:${faded}`);
  return out.join(';');
}
