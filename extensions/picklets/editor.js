/* global pickletNotation */
/**
 * The visual editor for a `picklet` block (process/PICKLETS_EXTENSION.md). The
 * app runs it in a fenced frame over the chapter's text and gives it one block
 * and the book's pictures; docs/EXTENSIONS.md has the messages. Lines are read
 * and written by picklet-notation.js, and only the ones the author changes are
 * written again.
 */

/** How far the reader drags the thumb, and the corner it starts in: picklets.js. */
const TRAVEL = 200;
const THUMB = 100;

const MARKUP = `
<div class="bar">
  <button type="button" id="done" class="main">Done</button>
  <span class="group">
    <button type="button" id="undo">Undo</button>
    <button type="button" id="redo">Redo</button>
  </span>
  <fieldset class="group switch">
    <legend>Move</legend>
    <label><input type="radio" name="moves" value="start"><span>Start</span></label>
    <label><input type="radio" name="moves" value="both" checked><span>Both</span></label>
    <label><input type="radio" name="moves" value="end"><span>End</span></label>
  </fieldset>
  <button type="button" id="try" aria-pressed="false">Try it</button>
  <button type="button" id="far" aria-pressed="false" title="For layers that go past the edge">More room</button>
</div>
<div class="work">
  <div class="view">
    <div id="stage" tabindex="0" role="group" aria-label="The page. Arrow keys move the chosen layer, ten pixels at a time with Shift.">
      <div id="page">
        <div id="layers"></div>
        <div id="edge"></div>
        <svg id="marks" aria-hidden="true"></svg>
        <div id="thumb" hidden></div>
      </div>
    </div>
    <label class="slide"><span>Start</span><input type="range" id="slide" min="0" max="1" step="0.01" value="0" aria-label="How far the page has been dragged"><span aria-hidden="true">End</span></label>
  </div>
  <div class="side">
    <div class="tools">
      <button type="button" id="add">Add a picture</button>
      <button type="button" id="front" title="Alt+Up in the list">Forward</button>
      <button type="button" id="back" title="Alt+Down in the list">Back</button>
      <button type="button" id="hide" aria-pressed="false">Hide</button>
      <button type="button" id="copy">Copy</button>
      <button type="button" id="paste">Paste</button>
      <button type="button" id="remove">Remove</button>
    </div>
    <div id="pictures" hidden>
      <label class="wide">Find <input type="search" id="find"></label>
      <div id="found"></div>
    </div>
    <div id="list" role="listbox" tabindex="0" aria-label="Layers, front to back"></div>
    <form id="fields" hidden>
      <div class="row" role="group" aria-label="Start"><b>Start</b>
        <label>x <input type="number" data-field="start.x"></label>
        <label>y <input type="number" data-field="start.y"></label>
        <label>turn <input type="number" step="any" data-field="start.turn"></label></div>
      <div class="row" role="group" aria-label="End"><b>End</b>
        <label>x <input type="number" data-field="end.x"></label>
        <label>y <input type="number" data-field="end.y"></label>
        <label>turn <input type="number" step="any" data-field="end.turn"></label></div>
      <div class="row" role="group" aria-label="Turns about"><b>Turns about</b>
        <label>x <input type="number" step="any" data-field="pivot.x"></label>
        <label>y <input type="number" step="any" data-field="pivot.y"></label>
        <button type="button" id="middle">Middle</button></div>
      <div class="row"><b id="faded">Faded</b>
        <input type="number" min="0" max="1" step="0.05" placeholder="1" aria-labelledby="faded" data-field="faded"></div>
      <label class="wide">Words in the picture <input type="text" data-field="words"></label>
    </form>
  </div>
</div>
<div id="said" role="status" class="unseen"></div>`;

/** Called by the app once the scripts are loaded. @param {MessagePort} port */
// eslint-disable-next-line no-unused-vars
function startEditor(port) {
  document.body.innerHTML = MARKUP;
  const $ = id => document.getElementById(id);
  const svg = (name, attributes) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const key in attributes) element.setAttribute(key, attributes[key]);
    return element;
  };

  /** The page being edited: { number, size, images }. */
  let page = null;
  /** The block's lines, back to front: { id, text, layer?, hidden? }. */
  let lines = [];
  let chosen = null; // a line's id
  let slid = 0; // how far the page has been dragged, 0 to 1
  let moves = 'both';
  let trying = false;
  let far = false; // the page drawn small, with room around it
  let drag = null;
  let scale = 1;
  let nextId = 1;
  let copied = '';
  let undone = [];
  let done = [];
  /** What the last step changed, so that typing a number is one step of undo. */
  let lastKey = null;
  let lastTime = 0;

  // ---- The book's pictures --------------------------------------------------

  /** By href: { url, width, height, alpha, waiting }. They outlive the page. */
  const pictures = new Map();

  function picture(href, then) {
    let known = pictures.get(href);
    if (!known) {
      known = { url: null, width: 0, height: 0, alpha: null, waiting: [] };
      pictures.set(href, known);
      port.postMessage({ type: 'want-image', href });
    }
    if (then) {
      if (known.url) then(known);
      else known.waiting.push(then);
    }
    return known;
  }

  function received({ href, mediaType, bytes }) {
    const known = pictures.get(href);
    if (!known || known.url) return;
    const url = URL.createObjectURL(new Blob([bytes], { type: mediaType }));
    const img = new Image();
    img.onload = () => {
      known.url = url;
      known.width = img.naturalWidth;
      known.height = img.naturalHeight;
      known.alpha = alphaOf(img);
      for (const then of known.waiting.splice(0)) then(known);
      draw();
    };
    img.src = url;
  }

  /** Where the picture can be seen, so that a click goes through its clear parts. */
  function alphaOf(img) {
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (!width || !height) return null;
    const shrink = Math.min(1, 512 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * shrink));
    canvas.height = Math.max(1, Math.round(height * shrink));
    const context = canvas.getContext('2d');
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    return (x, y) => {
      const column = Math.floor((x / width) * canvas.width);
      const row = Math.floor((y / height) * canvas.height);
      if (column < 0 || row < 0 || column >= canvas.width || row >= canvas.height) return 0;
      return data[(row * canvas.width + column) * 4 + 3];
    };
  }

  const puppetry = ({ layer, frames }) => frames || layer?.on !== undefined || layer?.through;

  const hrefs = () => page.images.map(image => image.href);

  function pictureOf(layer) {
    const found = pickletNotation.find(layer.image, hrefs());
    return found.length === 1 ? picture(found[0]) : null;
  }

  // ---- Places ---------------------------------------------------------------

  /** Where a layer starts and ends, with every number filled in. */
  function placesOf({ start, end }) {
    const from = { x: start.x, y: start.y, turn: start.turn || 0 };
    const to = end ? { x: end.x, y: end.y, turn: end.turn === undefined ? from.turn : end.turn } : from;
    return [from, to];
  }

  /** Put them back, leaving out what goes without saying. */
  function setPlaces(layer, from, to) {
    const still = from.x === to.x && from.y === to.y && from.turn === to.turn;
    layer.start = { x: from.x, y: from.y };
    if (from.turn !== 0) layer.start.turn = from.turn;
    if (still) delete layer.end;
    else {
      layer.end = { x: to.x, y: to.y };
      if (to.turn !== from.turn) layer.end.turn = to.turn;
    }
  }

  function placeAt(layer, t) {
    const [from, to] = placesOf(layer);
    const between = key => from[key] + (to[key] - from[key]) * t;
    return { x: between('x'), y: between('y'), turn: between('turn') };
  }

  /** The point in the picture that it turns about. */
  function pivotOf(layer) {
    if (layer.pivot) return layer.pivot;
    const { width = 0, height = 0 } = pictureOf(layer) || {};
    return { x: width / 2, y: height / 2 };
  }

  /** A point of the picture, as a point of the page. */
  function onPage(place, pivot, x, y) {
    const angle = (place.turn * Math.PI) / 180;
    const [dx, dy] = [x - pivot.x, y - pivot.y];
    return {
      x: place.x + pivot.x + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: place.y + pivot.y + dx * Math.sin(angle) + dy * Math.cos(angle),
    };
  }

  /** Change the ends of a move that `which` names. */
  function change(layer, which, how) {
    let [from, to] = placesOf(layer);
    if (which !== 'end') from = how(from);
    if (which !== 'start') to = how(to);
    setPlaces(layer, from, to);
  }

  const shift = (dx, dy) => at => ({
    ...at,
    x: Math.round((at.x + dx) * 100) / 100,
    y: Math.round((at.y + dy) * 100) / 100,
  });

  // ---- Changes, and undoing them --------------------------------------------

  const lineOf = id => lines.find(line => line.id === id);
  const chosenLine = () => lineOf(chosen);
  const textOf = () => lines.map(line => line.text).join('\n');
  const snapshot = () => lines.map(line => ({ ...line, layer: line.layer && structuredClone(line.layer) }));
  const state = () => ({ lines: snapshot(), chosen });

  /** Make a change: one step of undo, or part of the last when `key` repeats. */
  function edit(key, act) {
    const before = state();
    const textBefore = textOf();
    act();
    for (const line of lines) if (line.changed) write(line);
    record(key, before, textBefore);
  }

  function write(line) {
    line.text = pickletNotation.write(line.layer);
    delete line.changed;
  }

  function record(key, before, textBefore) {
    if (textOf() !== textBefore) {
      const now = Date.now();
      const same = key !== null && key === lastKey && now - lastTime < 1500;
      if (!same) done.push(before);
      undone = [];
      lastKey = key;
      lastTime = now;
      send();
    }
    draw();
  }

  function send() {
    port.postMessage({ type: 'change', page: page.number, text: textOf() });
  }

  function step(from, to) {
    if (from.length === 0 || drag) return;
    to.push(state());
    ({ lines, chosen } = from.pop());
    lastKey = null;
    send();
    draw();
  }
  const undo = () => step(done, undone);
  const redo = () => step(undone, done);

  function choose(id) {
    chosen = id;
    draw();
  }

  // ---- Drawing --------------------------------------------------------------

  const shapes = new Map(); // a layer's <img>, by the line's id

  function draw() {
    if (!page) return;
    drawPage();
    drawMarks();
    drawList();
    drawFields();
    const line = chosenLine();
    const at = lines.indexOf(line);
    $('undo').disabled = done.length === 0;
    $('redo').disabled = undone.length === 0;
    $('front').disabled = !line || !lines.slice(at + 1).some(other => other.layer);
    $('back').disabled = !line || !lines.slice(0, at).some(other => other.layer);
    for (const id of ['hide', 'copy', 'remove']) $(id).disabled = !line;
    $('hide').setAttribute('aria-pressed', String(!!line?.hidden));
    $('paste').disabled = copied === '';
  }

  function drawPage() {
    const { width, height } = page.size;
    const room = $('stage').getBoundingClientRect();
    // Room around the page, for pictures and handles that go past its edge.
    scale = Math.max(0.1, Math.min((room.width - 48) / width, (room.height - 48) / height, 3));
    if (far) scale *= 0.45;
    const at = [(room.width - width * scale) / 2, (room.height - height * scale) / 2];
    Object.assign($('page').style, {
      width: `${width}px`,
      height: `${height}px`,
      transform: `translate(${at[0]}px, ${at[1]}px) scale(${scale})`,
    });
    const kept = new Set();
    let before = null;
    for (const line of lines) {
      if (!line.layer) continue;
      const known = pictureOf(line.layer);
      let img = shapes.get(line.id);
      if (!img) {
        img = document.createElement('img');
        img.alt = '';
        img.draggable = false;
        shapes.set(line.id, img);
      }
      kept.add(line.id);
      if (known?.url && img.src !== known.url) img.src = known.url;
      const place = placeAt(line.layer, slid);
      const pivot = pivotOf(line.layer);
      img.hidden = !known?.url || !!line.hidden;
      img.style.opacity = line.layer.faded ?? '';
      img.style.transformOrigin = `${pivot.x}px ${pivot.y}px`;
      img.style.transform = `translate(${place.x}px, ${place.y}px) rotate(${place.turn}deg)`;
      const next = before ? before.nextSibling : $('layers').firstChild;
      if (next !== img) $('layers').insertBefore(img, next);
      before = img;
    }
    for (const [id, img] of shapes) {
      if (kept.has(id)) continue;
      img.remove();
      shapes.delete(id);
    }
    const thumb = $('thumb');
    thumb.hidden = !trying;
    Object.assign(thumb.style, {
      left: `${width - THUMB - slid * TRAVEL}px`,
      top: `${height - THUMB}px`,
      width: `${THUMB}px`,
      height: `${THUMB}px`,
    });
    $('stage').classList.toggle('trying', trying);
    $('try').setAttribute('aria-pressed', String(trying));
    if (Number($('slide').value) !== slid) $('slide').value = slid;
  }

  /** The chosen layer's two places: an outline, a pin and a turning handle for each. */
  function drawMarks() {
    const marks = $('marks');
    marks.replaceChildren();
    const line = chosenLine();
    const known = line && pictureOf(line.layer);
    if (!known?.url || trying) return;
    const { width, height } = known;
    const pivot = pivotOf(line.layer);
    const [from, to] = placesOf(line.layer);
    const px = 1 / scale;
    marks.style.setProperty('--px', `${px}px`);
    const add = (name, attributes) => marks.appendChild(svg(name, attributes));
    const centre = place => onPage(place, pivot, pivot.x, pivot.y);

    const one = from === to || !line.layer.end;
    const ends = one ? [[from, moves]] : [[to, 'end'], [from, 'start']];
    if (!one) {
      const [a, b] = [centre(from), centre(to)];
      add('line', { class: 'path', x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    }
    for (const [place, which] of ends) {
      const corners = [[0, 0], [width, 0], [width, height], [0, height]]
        .map(([x, y]) => onPage(place, pivot, x, y))
        .map(({ x, y }) => `${x},${y}`);
      const kind = one ? 'start' : which;
      add('polygon', { class: `outline ${kind}`, points: corners.join(' ') });
    }
    for (const [place, which] of ends) {
      const kind = one ? 'start' : which;
      const middle = centre(place);
      const top = onPage(place, pivot, pivot.x, pivot.y - 44 * px);
      add('line', { class: `stem ${kind}`, x1: middle.x, y1: middle.y, x2: top.x, y2: top.y });
      // A second, unseen circle makes each one big enough for a finger.
      for (const [handle, at, size] of [['turn', top, 6], ['pin', middle, 8]]) {
        add('circle', { class: `${handle} ${kind}`, cx: at.x, cy: at.y, r: size * px });
        const grip = add('circle', { class: 'grip', cx: at.x, cy: at.y, r: 16 * px });
        grip.dataset.handle = handle;
        grip.dataset.which = which;
      }
    }
  }

  function drawList() {
    const list = $('list');
    const rows = lines.filter(line => line.layer).reverse();
    list.replaceChildren(
      ...rows.map(line => {
        const row = document.createElement('div');
        row.id = `layer-${line.id}`;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(line.id === chosen));
        row.classList.toggle('hidden-layer', !!line.hidden);
        const known = pictureOf(line.layer);
        const small = document.createElement('img');
        small.alt = '';
        if (known?.url) small.src = known.url;
        const name = document.createElement('span');
        name.textContent = line.layer.image;
        const note = document.createElement('small');
        note.textContent = !known ? 'not in the book' : line.hidden ? 'hidden here' : line.layer.end ? '' : 'still';
        row.append(small, name, note);
        return row;
      })
    );
    if (rows.length === 0) {
      const empty = document.createElement('p');
      empty.textContent = 'No pictures on this page yet.';
      list.append(empty);
    }
    if (chosen === null) list.removeAttribute('aria-activedescendant');
    else {
      list.setAttribute('aria-activedescendant', `layer-${chosen}`);
      $(`layer-${chosen}`)?.scrollIntoView({ block: 'nearest' });
    }
  }

  function drawFields() {
    const line = chosenLine();
    $('fields').hidden = !line;
    if (!line) return;
    const [start, end] = placesOf(line.layer);
    const pivot = pivotOf(line.layer);
    const values = { start, end, pivot, faded: line.layer.faded, words: line.layer.words };
    for (const input of $('fields').querySelectorAll('[data-field]')) {
      const [name, key] = input.dataset.field.split('.');
      const value = key ? values[name][key] : values[name];
      const text = value === undefined ? '' : String(key ? Math.round(value * 100) / 100 : value);
      // Never rewrite a number that is being typed: "1." and "-" are on the way to one.
      if (input !== document.activeElement || typing !== input) input.value = text;
    }
    $('middle').disabled = !line.layer.pivot;
  }

  // ---- The fields -----------------------------------------------------------

  let typing = null;

  $('fields').addEventListener('submit', event => event.preventDefault());
  $('fields').addEventListener('input', ({ target }) => {
    const line = chosenLine();
    if (!line) return;
    typing = target;
    const [name, key] = target.dataset.field.split('.');
    const value = target.value === '' ? undefined : Number(target.value);
    if (name === 'words') {
      setField(line, target, layer => {
        if (target.value === '') delete layer.words;
        else layer.words = target.value;
      });
    } else if (name === 'faded') {
      if (target.validity.badInput || value < 0 || value > 1) return;
      setField(line, target, layer => {
        if (value === undefined || value === 1) delete layer.faded;
        else layer.faded = value;
      });
    } else if (value === undefined || !Number.isFinite(value)) {
      return;
    } else if (name === 'pivot') {
      setField(line, target, layer => (layer.pivot = { ...pivotOf(layer), [key]: value }));
    } else {
      const still = !line.layer.end;
      setField(line, target, layer => {
        // A still layer keeps still unless its end is changed, or only its start is to move.
        const which = name === 'start' && still && moves !== 'start' ? 'both' : name;
        change(layer, which, at => ({ ...at, [key]: value }));
      });
    }
    if (name === 'start') slide(0);
    if (name === 'end') slide(1);
  });
  function setField(line, input, act) {
    edit(`${line.id} ${input.dataset.field}`, () => {
      act(line.layer);
      line.changed = true;
    });
  }
  $('fields').addEventListener('focusout', () => {
    typing = null;
    lastKey = null;
    drawFields();
  });
  $('middle').onclick = () =>
    edit(null, () => {
      delete chosenLine().layer.pivot;
      chosenLine().changed = true;
    });

  // ---- Moving and turning on the page ---------------------------------------

  function pointOnPage(event) {
    const box = $('page').getBoundingClientRect();
    return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
  }

  /** The front layer that can be seen at a point. */
  function layerAt(point) {
    return lines.findLast(({ layer, hidden }) => {
      const known = layer && !hidden && pictureOf(layer);
      if (!known?.url) return false;
      const place = placeAt(layer, slid);
      const pivot = pivotOf(layer);
      const about = { x: place.x + pivot.x, y: place.y + pivot.y };
      const angle = (-place.turn * Math.PI) / 180;
      const [dx, dy] = [point.x - about.x, point.y - about.y];
      const x = pivot.x + dx * Math.cos(angle) - dy * Math.sin(angle);
      const y = pivot.y + dx * Math.sin(angle) + dy * Math.cos(angle);
      if (x < 0 || y < 0 || x >= known.width || y >= known.height) return false;
      return known.alpha ? known.alpha(x, y) > 20 : true;
    });
  }

  $('stage').addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag || !page) return;
    const point = pointOnPage(event);
    const { handle, which } = event.target.dataset;
    if (trying) {
      if (event.target.id !== 'thumb') return;
      drag = { kind: 'try', from: event.clientX / scale + slid * TRAVEL };
    } else {
      const line = handle ? chosenLine() : layerAt(point);
      if (!line) {
        choose(null);
        return;
      }
      if (line.id !== chosen) choose(line.id);
      const [from, to] = placesOf(line.layer);
      drag = {
        kind: handle || 'move',
        // A layer that has moved apart follows the switch; its pins move their own end.
        which: which || moves,
        id: line.id,
        point,
        places: [from, to],
        before: state(),
        textBefore: textOf(),
        turned: 0,
        angle: null,
      };
      if (handle === 'turn') drag.angle = angleTo(line.layer, which, point);
    }
    drag.pointer = event.pointerId;
    event.preventDefault();
    $('stage').focus({ preventScroll: true });
    $('stage').setPointerCapture(event.pointerId);
  });

  function angleTo(layer, which, point) {
    const place = placesOf(layer)[which === 'end' ? 1 : 0];
    const pivot = pivotOf(layer);
    return (Math.atan2(point.y - place.y - pivot.y, point.x - place.x - pivot.x) * 180) / Math.PI;
  }

  $('stage').addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    if (drag.kind === 'try') {
      slide((drag.from - event.clientX / scale) / TRAVEL);
      return;
    }
    const line = lineOf(drag.id);
    const point = pointOnPage(event);
    if (drag.kind === 'turn') {
      const angle = angleTo(line.layer, drag.which, point);
      // The short way round, so that going past the half turn carries on.
      drag.turned += ((angle - drag.angle + 540) % 360) - 180;
      drag.angle = angle;
    }
    const [dx, dy] = [Math.round(point.x - drag.point.x), Math.round(point.y - drag.point.y)];
    const act =
      drag.kind === 'turn'
        ? at => {
            const turn = at.turn + drag.turned;
            return { ...at, turn: event.shiftKey ? Math.round(turn / 15) * 15 : Math.round(turn) };
          }
        : shift(dx, dy);
    setPlaces(line.layer, ...drag.places);
    // A press that never moves leaves the line as it was written.
    if (dx !== 0 || dy !== 0 || drag.moved) {
      drag.moved = true;
      change(line.layer, drag.which, act);
      line.changed = true;
    }
    drawPage();
    drawMarks();
    drawFields();
  });

  function drop(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { kind, id, before, textBefore } = drag;
    drag = null;
    if (kind === 'try') {
      if (slid < 1) springBack();
      return;
    }
    const line = lineOf(id);
    if (line.changed) write(line);
    record(null, before, textBefore);
    say(line);
  }
  $('stage').addEventListener('pointerup', drop);
  $('stage').addEventListener('pointercancel', drop);

  function springBack() {
    const [from, began] = [slid, performance.now()];
    const quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tick = now => {
      if (drag || !trying) return;
      const left = quick ? 0 : Math.max(0, 1 - (now - began) / 300);
      slide(from * left);
      if (left > 0) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function slide(to) {
    slid = Math.min(1, Math.max(0, to));
    drawPage();
  }

  $('stage').addEventListener('keydown', event => {
    const far = event.shiftKey ? 10 : 1;
    const by = { ArrowLeft: [-far, 0], ArrowRight: [far, 0], ArrowUp: [0, -far], ArrowDown: [0, far] };
    const line = chosenLine();
    if (!by[event.key] || !line || trying || drag || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    edit(`${line.id} nudge ${moves}`, () => {
      change(line.layer, moves, shift(...by[event.key]));
      line.changed = true;
    });
    say(line);
  });

  function say({ layer }) {
    const [start, end] = placesOf(layer);
    const at = place => `${place.x}, ${place.y}${place.turn ? `, turned ${place.turn}` : ''}`;
    $('said').textContent = `${layer.image}: starts at ${at(start)}` + (layer.end ? `; ends at ${at(end)}` : '');
  }

  // ---- The bar and the list -------------------------------------------------

  $('done').onclick = () => port.postMessage({ type: 'done' });
  $('undo').onclick = undo;
  $('redo').onclick = redo;
  $('slide').oninput = event => slide(Number(event.target.value));
  $('try').onclick = () => {
    trying = !trying;
    slid = 0;
    draw();
  };
  $('far').onclick = () => {
    far = !far;
    $('far').setAttribute('aria-pressed', String(far));
    draw();
  };
  for (const input of document.getElementsByName('moves')) {
    input.onchange = () => {
      moves = input.value;
      if (moves === 'start') slide(0);
      if (moves === 'end') slide(1);
      draw();
    };
  }

  /** Swap with the next layer forward (1) or back (-1). */
  function reorder(by) {
    const line = chosenLine();
    let at = lines.indexOf(line);
    let to = at + by;
    while (lines[to] && !lines[to].layer) to += by;
    if (!line || !lines[to]) return;
    edit(null, () => ([lines[at], lines[to]] = [lines[to], lines[at]]));
  }

  function remove() {
    const line = chosenLine();
    if (!line) return;
    const at = lines.indexOf(line);
    const near = lines.slice(0, at).findLast(other => other.layer) || lines.slice(at + 1).find(other => other.layer);
    edit(null, () => {
      lines = lines.filter(other => other !== line);
      chosen = near ? near.id : null;
    });
  }

  /** Add layers in front of the chosen one, or in front of everything. */
  function insert(layers) {
    if (layers.length === 0) return;
    edit(null, () => {
      const line = chosenLine();
      const at = line ? lines.indexOf(line) + 1 : lines.length;
      const added = layers.map(layer => ({ id: nextId++, text: pickletNotation.write(layer), layer }));
      lines.splice(at, 0, ...added);
      // An empty block is one blank line, which a layer takes the place of.
      if (lines.every(other => other.layer || other.text === '')) lines = lines.filter(other => other.layer);
      chosen = added[added.length - 1].id;
    });
  }

  $('front').onclick = () => reorder(1);
  $('back').onclick = () => reorder(-1);
  $('remove').onclick = remove;
  $('hide').onclick = () => {
    const line = chosenLine();
    line.hidden = !line.hidden;
    draw();
  };

  $('list').addEventListener('click', event => {
    const row = event.target.closest('[role=option]');
    if (row) choose(Number(row.id.slice(6)));
  });
  $('list').addEventListener('keydown', event => {
    const rows = lines.filter(line => line.layer).reverse();
    const at = rows.findIndex(line => line.id === chosen);
    if (event.key === 'Delete' || event.key === 'Backspace') remove();
    else if (event.key === 'ArrowUp' && event.altKey) reorder(1);
    else if (event.key === 'ArrowDown' && event.altKey) reorder(-1);
    else {
      const to = { ArrowUp: Math.max(0, at - 1), ArrowDown: at + 1, Home: 0, End: rows.length - 1 }[event.key];
      if (to === undefined) return;
      if (rows[to]) choose(rows[to].id);
    }
    event.preventDefault();
  });

  // ---- Copy and paste, between pages and with the chapter's text ------------

  const inField = () => document.activeElement?.matches('input:not([type=range]):not([type=radio])');

  // Safari sends `copy` with nothing selected only if this one is answered.
  document.addEventListener('beforecopy', event => {
    if (!inField() && chosen !== null) event.preventDefault();
  });
  document.addEventListener('copy', event => {
    const line = chosenLine();
    if (inField() || !line) return;
    copied = line.text;
    event.clipboardData.setData('text/plain', copied);
    event.preventDefault();
    draw();
  });
  document.addEventListener('paste', event => {
    if (inField()) return;
    event.preventDefault();
    pasteText(event.clipboardData.getData('text/plain'));
  });
  function pasteText(text) {
    const read = pickletNotation.read(text.trim());
    if (read.some(line => line.error || puppetry(line))) {
      $('said').textContent = 'What was copied is not a layer.';
      return;
    }
    insert(read.flatMap(line => (line.layer ? [line.layer] : [])));
  }
  $('copy').onclick = () => {
    copied = chosenLine().text;
    document.execCommand('copy');
    draw();
  };
  $('paste').onclick = () => pasteText(copied);

  // ---- Adding a picture -----------------------------------------------------

  const inSight = new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      inSight.unobserve(target);
      picture(target.dataset.href, ({ url }) => (target.firstChild.src = url));
    }
  });

  function drawPictures() {
    const wanted = $('find').value.trim().toLowerCase();
    inSight.disconnect();
    const buttons = hrefs().flatMap(href => {
      const name = pickletNotation.nameOf(href, hrefs());
      const label = name || href.split('/').pop();
      if (!label.toLowerCase().includes(wanted)) return [];
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.href = href;
      button.disabled = !name;
      if (!name) button.title = 'Its file name has a space or a mark that a line can’t hold.';
      const img = document.createElement('img');
      img.alt = '';
      const text = document.createElement('span');
      text.textContent = label;
      button.append(img, text);
      button.onclick = () => addPicture(href, name);
      inSight.observe(button);
      return [button];
    });
    $('found').replaceChildren(...buttons);
    if (buttons.length === 0) $('found').textContent = wanted ? 'None found.' : 'The book has no pictures yet.';
  }

  function showPictures(shown) {
    $('pictures').hidden = !shown;
    $('add').setAttribute('aria-expanded', String(shown));
    if (!shown) return;
    $('find').value = '';
    drawPictures();
    $('find').focus();
  }
  $('add').setAttribute('aria-expanded', 'false');
  $('add').onclick = () => showPictures($('pictures').hidden);
  $('find').oninput = drawPictures;

  /** A new layer goes in the middle of the page, and stays still. */
  function addPicture(href, name) {
    const { number, size } = page;
    picture(href, ({ width, height }) => {
      // The author may have gone to another page while the picture came.
      if (page.number !== number) return;
      showPictures(false);
      const start = { x: Math.round((size.width - width) / 2), y: Math.round((size.height - height) / 2) };
      insert([{ image: name, start }]);
      $('list').focus();
    });
  }

  // ---- Keys for the whole editor --------------------------------------------

  document.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    if (event.key === 'Escape') {
      if (!$('pictures').hidden) {
        showPictures(false);
        $('add').focus();
      } else if (trying) $('try').click();
    } else if ((event.metaKey || event.ctrlKey) && (key === 'z' || key === 'y')) {
      event.preventDefault();
      typing = null;
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    }
  });

  // ---- Messages from the app ------------------------------------------------

  function open(message) {
    const read = pickletNotation.read(message.text);
    // Attached layers, poses and frames can't be shown here yet, and moving them would spoil them.
    const wrong = read.find(line => line.error || puppetry(line));
    const same = page && message.text === textOf();
    document.documentElement.style.colorScheme = message.dark ? 'dark' : 'light';
    for (const name in message.colors) {
      document.documentElement.style.setProperty(`--${name}`, message.colors[name]);
    }
    page = { number: message.page, size: message.size || { width: 320, height: 480 }, images: message.images };
    if (wrong) {
      port.postMessage({ type: 'unreadable', page: page.number, line: wrong.line });
      return;
    }
    drag = null;
    typing = null;
    // The same lines sent again, for a new look or new pictures, keep their undo.
    if (!same) {
      lines = read.map(({ text, layer }) => ({ id: nextId++, text, layer }));
      chosen = null;
      slid = 0;
      done = [];
      undone = [];
      lastKey = null;
    }
    if (!$('pictures').hidden) drawPictures();
    draw();
  }

  port.onmessage = ({ data }) => {
    if (data.type === 'open') open(data);
    else if (data.type === 'image') received(data);
  };
  new ResizeObserver(() => page && (drawPage(), drawMarks())).observe($('stage'));
  port.postMessage({ type: 'ready' });
}
