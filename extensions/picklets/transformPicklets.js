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
 * A layer that is `on` another, or has more than two poses, has its opening
 * transform written out instead, and data-chain, the poses and pins it hangs
 * from, for picklets.js to move it by. `frames 12` is data-frames on the div.
 *
 * The picture marked `drag` has data-way, how far across and down the reader drags
 * it, then where it starts: "-455,0,475,671". Without one, picklets.js makes a place to drag in the corner.
 * It and the pictures on it have the class picklet-held, which picklets.css hides
 * until picklets.js is ready for a drag.
 *
 * A picture marked `onward` has data-onward, how far across or down it goes with each
 * drag, then where it starts: "0,100,10,-90". picklets.js repeats it end to end, so it never runs out.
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
  const pictures = ctx.manifest
    .filter(item => item.mediaType.startsWith('image/'))
    .map(item => item.href);
  const page = ctx.viewport || { width: 320, height: 480 };

  for (const block of blocks) {
    const picklet = document.createElement('div');
    picklet.className = 'picklet';
    picklet.setAttribute('style', `width:${page.width}px;height:${page.height}px`);
    const notes = [];

    const lines = pickletNotation.read(block.textContent);
    const attached = pickletNotation.attach(lines);
    const frames = lines.filter(line => line.frames);
    if (frames.length > 0) picklet.setAttribute('data-frames', frames[0].frames);
    if (frames.length > 1) notes.push(`Line ${frames[1].line}: "frames" is here twice.`);

    let dragged = false;
    const held = new Set(); // the names of the picture to drag and those on it
    const drawn = [];
    for (const read of lines) {
      const { line, layer, error } = read;
      if (error) notes.push(`Line ${line}: ${error}.`);
      if (!layer) continue;
      const { chain, error: loose } = attached.get(read);
      if (loose) {
        notes.push(`Line ${line}: ${loose}.`);
        continue;
      }
      const found = pickletNotation.find(layer.image, pictures);
      if (found.length !== 1) {
        notes.push(
          found.length === 0
            ? `Line ${line}: the book has no picture called ${layer.image}.`
            : `Line ${line}: ${found.join(' and ')} share the name ${layer.image}.`
        );
        continue;
      }
      const img = document.createElement('img');
      img.setAttribute('src', relative(here, found[0]));
      img.setAttribute('alt', layer.words || '');
      if (layer.on === undefined && !layer.through) img.setAttribute('style', numbers(layer));
      else {
        const faded = layer.faded === undefined ? '' : `;opacity:${layer.faded}`;
        const opening = pickletNotation.transformAt(chain, 0);
        img.setAttribute('style', `transform-origin:0 0;transform:${opening}${faded}`);
        img.setAttribute('data-chain', JSON.stringify(chain));
      }
      if (layer.drag) {
        const way = pickletNotation.wayOf(layer);
        if (dragged) notes.push(`Line ${line}: another picture is already the one to drag.`);
        else if (way.error) notes.push(`Line ${line}: ${way.error}.`);
        else {
          img.setAttribute('data-way', `${way.x},${way.y},${layer.start.x},${layer.start.y}`);
          img.className = 'picklet-held';
          held.add(layer.image);
        }
        dragged = true;
      }
      if (layer.onward) {
        const way = pickletNotation.onwardOf(layer);
        if (way.error) notes.push(`Line ${line}: ${way.error}.`);
        else img.setAttribute('data-onward', `${way.x},${way.y},${layer.start.x},${layer.start.y}`);
      }
      picklet.append(img);
      drawn.push({ img, layer });
    }
    // A picture can be on one that is itself on the thumb, whatever the order of the lines.
    for (let before = -1; before !== held.size; ) {
      before = held.size;
      for (const { img, layer } of drawn) {
        if (!held.has(layer.on)) continue;
        img.className = 'picklet-held';
        held.add(layer.image);
      }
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
