/* global pickletNotation, pickletPoses */
/**
 * The visual editor for a `picklet` block (process/PICKLETS_EXTENSION.md). The
 * app runs it in a fenced frame over the chapter's text and gives it one block
 * and the book's pictures; docs/EXTENSIONS.md has the messages. Lines are read
 * and written by picklet-notation.js, and only the ones the author changes are
 * written again. picklet-poses.js does the sums for places, poses and pins.
 *
 * Most layers have a start and an end, and are moved by those. A layer with
 * poses of its own is moved one pose at a time, on the strip under the page,
 * which is only there when some layer has them.
 */

/** Without a picture to drag, how far the reader drags the corner, and its size: picklets.js. */
const TRAVEL = 200;
const THUMB = 100;
const FINGER = 44;

const MARKUP = `
<div class="bar">
  <button type="button" id="done" class="main">Done</button>
  <span class="group">
    <button type="button" id="undo">Undo</button>
    <button type="button" id="redo">Redo</button>
  </span>
  <fieldset class="group switch" id="ends">
    <legend>Move</legend>
    <label><input type="radio" name="moves" value="start"><span>Start</span></label>
    <label><input type="radio" name="moves" value="both" checked><span>Both</span></label>
    <label><input type="radio" name="moves" value="end"><span>End</span></label>
  </fieldset>
  <fieldset class="group switch" id="which" hidden>
    <legend>Move</legend>
    <label><input type="radio" name="reach" value="pose" checked><span>This pose</span></label>
    <label><input type="radio" name="reach" value="every"><span>Every pose</span></label>
  </fieldset>
  <button type="button" id="try" aria-pressed="false">Try it</button>
  <button type="button" id="far" aria-pressed="false" title="For layers that go past the edge">More room</button>
  <button type="button" id="ghosts" aria-pressed="true" title="Show the pose before, faintly" hidden>Ghost</button>
  <label class="group">Steps <input type="number" id="steps" min="1" max="99" placeholder="smooth" title="How many steps the reader sees"></label>
</div>
<div class="work">
  <div class="view">
    <div id="stage" tabindex="0" role="group" aria-label="The page. Arrow keys move the chosen layer, ten pixels at a time with Shift.">
      <div id="page">
        <div id="layers"></div>
        <div id="ghost"></div>
        <div id="edge"></div>
        <svg id="marks" aria-hidden="true"></svg>
        <div id="thumb" hidden></div>
      </div>
    </div>
    <label class="slide"><span>Start</span><input type="range" id="slide" min="0" max="1" step="0.01" value="0" aria-label="How far the page has been dragged"><span aria-hidden="true">End</span></label>
    <div class="poses">
      <div id="strip" role="listbox" tabindex="0" aria-label="Poses" aria-orientation="horizontal" title="Page Up and Page Down go from pose to pose" hidden></div>
      <button type="button" id="add-pose">Add pose</button>
      <button type="button" id="remove-pose" hidden>Remove pose</button>
    </div>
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
      <div class="row" id="pose-row" role="group" aria-labelledby="pose-name"><b id="pose-name"></b>
        <label>x <input type="number" step="any" data-field="pose.x"></label>
        <label>y <input type="number" step="any" data-field="pose.y"></label>
        <label>turn <input type="number" step="any" data-field="pose.turn"></label></div>
      <div class="row" id="start-row" role="group" aria-label="Start"><b>Start</b>
        <label>x <input type="number" step="any" data-field="start.x"></label>
        <label>y <input type="number" step="any" data-field="start.y"></label>
        <label>turn <input type="number" step="any" data-field="start.turn"></label></div>
      <div class="row" id="end-row" role="group" aria-label="End"><b>End</b>
        <label>x <input type="number" step="any" data-field="end.x"></label>
        <label>y <input type="number" step="any" data-field="end.y"></label>
        <label>turn <input type="number" step="any" data-field="end.turn"></label></div>
      <div class="row" role="group" aria-label="Turns about"><b>Turns about</b>
        <label>x <input type="number" step="any" data-field="pivot.x"></label>
        <label>y <input type="number" step="any" data-field="pivot.y"></label>
        <button type="button" id="middle">Middle</button>
        <button type="button" id="place-pin" aria-pressed="false">Point to it</button></div>
      <label class="tick"><input type="checkbox" id="drag"> The reader drags this</label>
      <label class="tick"><input type="checkbox" id="onward"> Keeps going</label>
      <label class="wide">Pinned to <select id="on"></select></label>
      <button type="button" id="own" aria-pressed="false" hidden>Poses of its own</button>
      <div class="row"><b id="faded">Faded</b>
        <input type="number" min="0" max="1" step="0.05" placeholder="1" aria-labelledby="faded" data-field="faded"></div>
      <label class="wide">Words in the picture <input type="text" data-field="words"></label>
    </form>
  </div>
</div>
<p id="told" role="alert" hidden></p>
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
  let moves = 'both'; // the ends that a move changes: start, both or end
  let reach = 'pose'; // and for a layer with poses: this pose, or every one
  let ghosts = true;
  let pinning = false; // the next press on the page places the chosen layer's pin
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
      known.small = smaller(img);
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

  const hrefs = () => page.images.map(image => image.href);

  function pictureOf(layer) {
    const found = pickletNotation.find(layer.image, hrefs());
    return found.length === 1 ? picture(found[0]) : null;
  }

  // ---- Places ---------------------------------------------------------------

  const layers = () => lines.flatMap(line => (line.layer ? [line.layer] : []));
  const { posed, list: placesIn, put: setPlaces } = pickletPoses;

  /** Where a layer starts and ends, with every number filled in. */
  function placesOf(layer) {
    const all = placesIn(layer);
    return [all[0], all[all.length - 1]];
  }

  /** How many poses the page has, or 0, and the one being shown, counted from 0. */
  const poseCount = () => pickletPoses.count(layers());
  const poseNow = () => Math.round(slid * (poseCount() - 1));

  /** The line of the picture that a layer is on, if there is just the one. */
  function parentOf(line) {
    if (line.layer.on === undefined) return undefined;
    const found = lines.filter(other => other.layer?.image === line.layer.on);
    return found.length === 1 ? found[0] : undefined;
  }
  const childrenOf = line => lines.filter(other => other.layer && parentOf(other) === line);

  /** A line and everything on it, near and far. */
  function withChildren(line, found = new Set()) {
    if (found.has(line)) return found;
    found.add(line);
    for (const child of childrenOf(line)) withChildren(child, found);
    return found;
  }

  /** The frame a layer's places are in when the page is dragged `t` of the way. */
  function frameAround(line, t, seen = [line]) {
    const parent = parentOf(line);
    if (!parent || seen.includes(parent)) return pickletPoses.NOWHERE;
    return frameOf(parent, t, [...seen, parent]);
  }

  function frameOf(line, t, seen = [line]) {
    return pickletPoses.frame(placeAt(line.layer, t), pivotOf(line.layer), frameAround(line, t, seen));
  }

  function placeAt(layer, t) {
    const [x, y, turn] = pickletNotation.poseAt(pickletNotation.posesOf(layer), t);
    return { x, y, turn };
  }

  /** The point in the picture that it turns about. */
  function pivotOf(layer) {
    if (layer.pivot) return layer.pivot;
    const { width = 0, height = 0 } = pictureOf(layer) || {};
    return { x: width / 2, y: height / 2 };
  }

  /** Change the ends of a move that `which` names: start, both or end. */
  function change(layer, which, how) {
    let [from, to] = placesOf(layer);
    if (which !== 'end') from = how(from);
    if (which !== 'start') to = how(to);
    setPlaces(layer, [from, to]);
  }

  /** Change the pose being shown, or every pose. */
  function changePose(layer, how) {
    const now = poseNow();
    const places = pickletPoses.spread(layer, poseCount());
    setPlaces(layer, places.map((at, i) => (reach === 'every' || i === now ? how(at) : at)));
  }

  /** Show the nearest pose, before one is changed. */
  function settle() {
    const many = poseCount();
    if (many) slid = poseNow() / (many - 1);
  }

  /** A picture that turns with others on it has to say where its pin is. */
  function pinParents() {
    for (const line of lines) {
      if (!line.layer || line.layer.pivot || !pictureOf(line.layer)?.url) continue;
      if (placesIn(line.layer).every(at => at.turn === 0) || childrenOf(line).length === 0) continue;
      line.layer.pivot = pivotOf(line.layer);
      line.changed = true;
    }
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
  const state = () => ({ lines: snapshot(), chosen, slid });

  /** Make a change: one step of undo, or part of the last when `key` repeats. */
  function edit(key, act) {
    const before = state();
    const textBefore = textOf();
    act();
    pinParents();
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
    const many = poseCount();
    const was = from.pop();
    ({ lines, chosen } = was);
    if (poseCount() !== many) slid = was.slid;
    lastKey = null;
    send();
    draw();
  }
  const undo = () => step(done, undone);
  const redo = () => step(undone, done);

  function choose(id) {
    chosen = id;
    pinning = false;
    draw();
  }

  // ---- Drawing --------------------------------------------------------------

  const shapes = new Map(); // a layer's <img>, by the line's id

  function draw() {
    if (!page) return;
    drawPage();
    drawMarks();
    drawList();
    drawStrip();
    drawFields();
    const line = chosenLine();
    const posing = line ? posed(line.layer) : poseCount() > 0;
    $('ends').hidden = posing;
    $('which').hidden = !posing;
    if ($('steps') !== document.activeElement) $('steps').value = framesLine()?.frames ?? '';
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
    const attached = pickletNotation.attach(lines);
    const shown = stepped();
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
      line.wrong = attached.get(line).error;
      img.hidden = !known?.url || !!line.hidden || !!line.wrong;
      img.style.opacity = line.layer.faded ?? '';
      img.style.transform = cssOf(frameOf(line, line.layer.drag && trying ? slid : shown));
      const next = before ? before.nextSibling : $('layers').firstChild;
      if (next !== img) $('layers').insertBefore(img, next);
      before = img;
    }
    for (const [id, img] of shapes) {
      if (kept.has(id)) continue;
      img.remove();
      shapes.delete(id);
    }
    drawGhost();
    const thumb = $('thumb');
    const held = thumbNow();
    thumb.hidden = !trying;
    Object.assign(thumb.style, {
      left: `${held.x + held.way.x * slid}px`,
      top: `${held.y + held.way.y * slid}px`,
      width: `${held.wide}px`,
      height: `${held.high}px`,
    });
    $('stage').classList.toggle('trying', trying);
    $('try').setAttribute('aria-pressed', String(trying));
    if (Number($('slide').value) !== slid) $('slide').value = slid;
  }

  /** What the reader drags: where it starts, how big it is and which way it goes. */
  function thumbNow() {
    const { width, height } = page.size;
    const held = lines.find(line => line.layer?.drag);
    const way = held && pickletNotation.wayOf(held.layer);
    const known = held && pictureOf(held.layer);
    if (!way || way.error || !known?.url) {
      return { x: width - THUMB, y: height - THUMB, wide: THUMB, high: THUMB, way: { x: -TRAVEL, y: 0 } };
    }
    const [wide, high] = [Math.max(FINGER, known.width), Math.max(FINGER, known.height)];
    const { x, y } = held.layer.start;
    return { x: x - (wide - known.width) / 2, y: y - (high - known.height) / 2, wide, high, way };
  }

  const cssOf = ({ x, y, turn }) => `translate(${x}px, ${y}px) rotate(${turn}deg)`;
  const framesLine = () => lines.find(line => line.frames);

  /** How far along the page is drawn: in the reader's steps, but a pose just as it was made. */
  function stepped() {
    const frames = framesLine()?.frames;
    const many = poseCount();
    const atPose = many > 0 && Math.abs(slid * (many - 1) - poseNow()) < 0.001;
    return !frames || (atPose && !trying) ? slid : Math.round(slid * frames) / frames;
  }

  /** The pose before, of the layers that have moved since. */
  function drawGhost() {
    const many = poseCount();
    const now = poseNow();
    const shown = [];
    if (many && ghosts && !trying && now > 0) {
      for (const line of lines) {
        if (!line.layer || line.hidden || line.wrong || !pictureOf(line.layer)?.url) continue;
        const before = cssOf(frameOf(line, (now - 1) / (many - 1)));
        if (before === cssOf(frameOf(line, now / (many - 1)))) continue;
        const img = shapes.get(line.id).cloneNode();
        img.style.transform = before;
        shown.push(img);
      }
    }
    $('ghost').replaceChildren(...shown);
  }

  /** The chosen layer: an outline, a pin and a turning handle for each end, or for its pose. */
  function drawMarks() {
    const marks = $('marks');
    marks.replaceChildren();
    const line = chosenLine();
    const known = line && pictureOf(line.layer);
    if (!known?.url || trying || line.wrong) return;
    const { width, height } = known;
    const { layer } = line;
    const pivot = pivotOf(layer);
    const px = 1 / scale;
    marks.style.setProperty('--px', `${px}px`);
    const add = (name, attributes) => marks.appendChild(svg(name, attributes));
    const centre = t => pickletPoses.out(frameOf(line, t), pivot);

    const one = posed(layer) || !layer.end;
    // Each is where to draw it, what its handles move, and its colour.
    const ends = one ? [[slid, posed(layer) ? 'pose' : moves, 'start']] : [[1, 'end', 'end'], [0, 'start', 'start']];
    // The way its pin goes, which bends when it is on something that turns.
    const many = poseCount();
    const parts = posed(layer) ? many - 1 : layer.on === undefined ? 1 : 12;
    if (posed(layer) || !one) {
      const way = Array.from({ length: parts + 1 }, (_, i) => centre(i / parts));
      add('polyline', { class: 'path', points: way.map(({ x, y }) => `${x},${y}`).join(' ') });
      if (posed(layer)) for (const { x, y } of way) add('circle', { class: 'dot', cx: x, cy: y, r: 2 * px });
    }
    for (const [t, , kind] of ends) {
      const frame = frameOf(line, t);
      const corners = [[0, 0], [width, 0], [width, height], [0, height]]
        .map(([x, y]) => pickletPoses.out(frame, { x, y }))
        .map(({ x, y }) => `${x},${y}`);
      add('polygon', { class: `outline ${kind}`, points: corners.join(' ') });
    }
    for (const [t, which, kind] of ends) {
      const frame = frameOf(line, t);
      const middle = pickletPoses.out(frame, pivot);
      const top = pickletPoses.out(frame, { x: pivot.x, y: pivot.y - 44 * px });
      add('line', { class: `stem ${kind}`, x1: middle.x, y1: middle.y, x2: top.x, y2: top.y });
      // A second, unseen circle makes each one big enough for a finger.
      for (const [handle, at, size] of [['turn', top, 6], ['pin', middle, 8]]) {
        add('circle', { class: `${handle} ${kind}`, cx: at.x, cy: at.y, r: size * px });
        const grip = add('circle', { class: 'grip', cx: at.x, cy: at.y, r: 16 * px });
        grip.dataset.handle = handle;
        grip.dataset.which = which;
        grip.dataset.t = t;
      }
    }
  }

  // ---- The strip of poses ---------------------------------------------------

  const TALL = 60; // a small page on the strip

  /** The picture drawn small, once, for the strip. */
  function smaller(img) {
    const by = Math.min(1, (2 * TALL) / page.size.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(img.naturalWidth * by));
    canvas.height = Math.max(1, Math.ceil(img.naturalHeight * by));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function drawStrip() {
    const strip = $('strip');
    const many = poseCount();
    strip.hidden = $('ghosts').hidden = $('remove-pose').hidden = many === 0;
    $('add-pose').disabled = many === 0 && !chosenLine();
    $('add-pose').title = $('add-pose').disabled ? 'Choose a layer first' : '';
    while (strip.children.length > many) strip.lastChild.remove();
    while (strip.children.length < many) {
      const item = document.createElement('div');
      item.id = `pose-${strip.children.length}`;
      item.setAttribute('role', 'option');
      item.append(document.createElement('canvas'), document.createElement('span'));
      strip.append(item);
    }
    [...strip.children].forEach((item, i) => {
      item.lastChild.textContent = i + 1;
      item.setAttribute('aria-label', `Pose ${i + 1} of ${many}`);
      drawSmall(item.firstChild, i / (many - 1));
    });
    markPose();
  }

  function markPose() {
    const strip = $('strip');
    if (strip.hidden) return;
    const now = poseNow();
    [...strip.children].forEach((item, i) => item.setAttribute('aria-selected', String(i === now)));
    strip.setAttribute('aria-activedescendant', `pose-${now}`);
    strip.children[now].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function drawSmall(canvas, t) {
    const { width, height } = page.size;
    const by = (2 * TALL) / height;
    canvas.width = Math.round(width * by);
    canvas.height = 2 * TALL;
    const context = canvas.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const line of lines) {
      const known = line.layer && !line.hidden && !line.wrong && pictureOf(line.layer);
      if (!known?.small) continue;
      const frame = frameOf(line, t);
      context.setTransform(by, 0, 0, by, 0, 0);
      context.translate(frame.x, frame.y);
      context.rotate((frame.turn * Math.PI) / 180);
      context.globalAlpha = line.layer.faded ?? 1;
      context.drawImage(known.small, 0, 0, known.width, known.height);
    }
  }

  function goTo(pose) {
    const many = poseCount();
    if (many) slide(Math.min(many - 1, Math.max(0, pose)) / (many - 1));
  }

  /** The first pose goes to the chosen layer and all it is pinned with; later ones to every posed layer. */
  function addPose() {
    const line = chosenLine();
    const many = poseCount();
    if (!many && !line) return;
    settle();
    const at = many ? poseNow() : 0;
    edit(null, () => {
      let root = line;
      if (!many) for (const seen = []; parentOf(root) && !seen.includes(root); ) {
        seen.push(root);
        root = parentOf(root);
      }
      const taking = many ? lines.filter(other => other.layer && posed(other.layer)) : withChildren(root);
      for (const other of taking) {
        setPlaces(other.layer, pickletPoses.add(pickletPoses.spread(other.layer, many || 2), at));
        delete other.layer.onward;
        other.changed = true;
      }
    });
    goTo(at + 1);
    draw();
    $('said').textContent = `Pose ${at + 2} of ${poseCount()} added.`;
  }

  function removePose() {
    const many = poseCount();
    if (!many) return;
    settle();
    const at = poseNow();
    edit(null, () => {
      for (const line of lines) {
        if (!line.layer || !posed(line.layer)) continue;
        setPlaces(line.layer, pickletPoses.spread(line.layer, many).filter((_, i) => i !== at));
        line.changed = true;
      }
    });
    if (poseCount()) goTo(Math.min(at, poseCount() - 1));
    else slide(at === 0 ? 0 : 1);
    draw();
  }

  $('add-pose').onclick = addPose;
  $('remove-pose').onclick = removePose;
  $('strip').addEventListener('click', event => {
    const item = event.target.closest('[role=option]');
    if (item) goTo(Number(item.id.slice(5)));
  });
  $('strip').addEventListener('keydown', event => {
    const now = poseNow();
    const to = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: poseCount() - 1 }[event.key];
    if (to !== undefined) goTo(to);
    else if (event.key === 'Delete' || event.key === 'Backspace') removePose();
    else return;
    event.preventDefault();
  });
  $('ghosts').onclick = () => {
    ghosts = !ghosts;
    $('ghosts').setAttribute('aria-pressed', String(ghosts));
    drawPage();
  };
  $('own').onclick = () => {
    const line = chosenLine();
    settle();
    edit(null, () => {
      const places = placesIn(line.layer);
      if (posed(line.layer)) setPlaces(line.layer, [places[0], places[places.length - 1]]);
      else {
        setPlaces(line.layer, pickletPoses.spread(line.layer, poseCount()));
        delete line.layer.onward;
      }
      line.changed = true;
    });
  };
  $('steps').oninput = ({ target }) => {
    const frames = target.value === '' ? undefined : Number(target.value);
    if (!target.validity.valid || (frames !== undefined && !Number.isInteger(frames))) return;
    edit('steps', () => {
      const line = framesLine();
      if (frames === undefined) lines = lines.filter(other => other !== line);
      else if (line) Object.assign(line, { frames, text: `frames ${frames}` });
      else lines.unshift({ id: nextId++, frames, text: `frames ${frames}` });
      if (lines.length === 0) lines.push({ id: nextId++, text: '' });
    });
  };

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
        note.textContent = !known
          ? 'not in the book'
          : line.wrong
            ? 'can’t be pinned'
            : line.hidden
              ? 'hidden here'
              : line.layer.on !== undefined
                ? `on ${line.layer.on}`
                : line.layer.end
                  ? ''
                  : 'still';
        if (line.wrong) row.title = `${line.wrong}.`;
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
    const many = poseCount();
    const own = posed(line.layer);
    const pose = own ? placeAt(line.layer, poseNow() / (many - 1)) : start;
    $('pose-row').hidden = !own;
    $('start-row').hidden = $('end-row').hidden = own;
    $('pose-name').textContent = reach === 'every' ? 'Every pose' : `Pose ${poseNow() + 1}`;
    $('drag').checked = !!line.layer.drag;
    const way = line.layer.onward
      ? { error: 'a picture that keeps going can’t be the one to drag' }
      : pickletNotation.wayOf(line.layer);
    $('drag').disabled = !line.layer.drag && !!way.error;
    $('drag').parentElement.title = way.error ? `${way.error[0].toUpperCase()}${way.error.slice(1)}.` : '';
    const onward = childrenOf(line).length
      ? { error: 'a picture with others pinned to it can’t go onward' }
      : pickletNotation.onwardOf(line.layer);
    $('onward').checked = !!line.layer.onward;
    $('onward').disabled = !line.layer.onward && !!onward.error;
    $('onward').parentElement.title = onward.error
      ? `${onward.error[0].toUpperCase()}${onward.error.slice(1)}.`
      : 'Every drag takes it further. The picture repeats, end to end.';
    $('own').hidden = many === 0;
    $('own').setAttribute('aria-pressed', String(own));
    $('place-pin').setAttribute('aria-pressed', String(pinning));
    $('stage').classList.toggle('pinning', pinning);
    drawPinnedTo(line);
    const values = { start, end, pose, pivot, faded: line.layer.faded, words: line.layer.words };
    for (const input of $('fields').querySelectorAll('[data-field]')) {
      const [name, key] = input.dataset.field.split('.');
      const value = key ? values[name][key] : values[name];
      const text = value === undefined ? '' : String(key ? Math.round(value * 100) / 100 : value);
      // Never rewrite a number that is being typed: "1." and "-" are on the way to one.
      if (input !== document.activeElement || typing !== input) input.value = text;
    }
    $('middle').disabled = !line.layer.pivot;
  }

  /** The layers a picture can go on: not itself or what is on it, nor one of two alike. */
  function drawPinnedTo(line) {
    if ($('on') === document.activeElement) return;
    const taken = withChildren(line);
    const names = layers().map(layer => layer.image);
    const free = lines
      .filter(other => other.layer && !other.layer.onward && !taken.has(other))
      .map(other => other.layer.image)
      .filter(name => names.filter(other => other === name).length === 1)
      .reverse();
    const { on } = line.layer;
    if (on !== undefined && !free.includes(on)) free.unshift(on);
    $('on').replaceChildren(
      new Option('nothing', ''),
      ...free.map(name => new Option(name, name))
    );
    $('on').value = on ?? '';
  }

  /** Pin a layer to another, or to nothing, leaving it where it is on the page being shown. */
  function pinTo(line, name) {
    const from = frameAround(line, slid);
    if (name === '') delete line.layer.on;
    else {
      line.layer.on = name;
      delete line.layer.drag;
      delete line.layer.onward;
    }
    const to = frameAround(line, slid);
    const pivot = pivotOf(line.layer);
    setPlaces(line.layer, placesIn(line.layer).map(at => tidy(pickletPoses.carry(at, pivot, from, to))));
    line.changed = true;
  }

  const tidy = ({ x, y, turn }) => ({ x: round(x), y: round(y), turn: round(turn) });
  const round = value => Math.round(value * 100) / 100 || 0;

  $('on').onchange = ({ target }) => {
    const line = chosenLine();
    settle();
    target.blur();
    edit(null, () => pinTo(line, target.value));
  };
  $('drag').onchange = ({ target }) =>
    edit(null, () => {
      // There is only one on a page.
      for (const line of lines) {
        const drags = line.id === chosen && target.checked;
        if (!line.layer || !!line.layer.drag === drags) continue;
        if (drags) line.layer.drag = true;
        else delete line.layer.drag;
        line.changed = true;
      }
    });
  $('onward').onchange = ({ target }) =>
    edit(null, () => {
      const line = chosenLine();
      if (target.checked) line.layer.onward = true;
      else delete line.layer.onward;
      line.changed = true;
    });
  $('place-pin').onclick = () => {
    pinning = !pinning;
    draw();
    if (pinning) tell('Press the place on the picture where the pin goes.');
  };

  /** Turn about another point of the picture, leaving it where it is. */
  function setPivot(layer, pivot) {
    const was = pivotOf(layer);
    setPlaces(layer, placesIn(layer).map(at => tidy(pickletPoses.repin(at, was, pivot))));
    layer.pivot = pivot;
  }

  let telling = 0;
  function tell(text) {
    $('told').textContent = text;
    $('told').hidden = false;
    clearTimeout(telling);
    telling = setTimeout(() => ($('told').hidden = true), 6000);
  }

  // ---- The fields -----------------------------------------------------------

  let typing = null;

  $('fields').addEventListener('submit', event => event.preventDefault());
  $('fields').addEventListener('input', ({ target }) => {
    const line = chosenLine();
    if (!line || !target.dataset.field) return;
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
      setField(line, target, layer => setPivot(layer, { ...pivotOf(layer), [key]: value }));
    } else if (name === 'pose') {
      settle();
      const by = value - placeAt(line.layer, slid)[key];
      setField(line, target, layer => changePose(layer, at => ({ ...at, [key]: round(at[key] + by) })));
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
      const { layer } = chosenLine();
      const was = layer.pivot;
      delete layer.pivot;
      const middle = pivotOf(layer);
      Object.assign(layer, { pivot: was });
      setPivot(layer, middle);
      delete layer.pivot;
      chosenLine().changed = true;
    });

  // ---- Moving and turning on the page ---------------------------------------

  function pointOnPage(event) {
    const box = $('page').getBoundingClientRect();
    return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
  }

  /** The front layer that can be seen at a point. */
  function layerAt(point) {
    return lines.findLast(line => {
      const known = line.layer && !line.hidden && !line.wrong && pictureOf(line.layer);
      if (!known?.url) return false;
      const { x, y } = pickletPoses.into(frameOf(line, slid), point);
      if (x < 0 || y < 0 || x >= known.width || y >= known.height) return false;
      return known.alpha ? known.alpha(x, y) > 20 : true;
    });
  }

  $('stage').addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag || !page) return;
    const point = pointOnPage(event);
    const { handle, which, t } = event.target.dataset;
    if (pinning && chosenLine()) {
      const line = chosenLine();
      const { x, y } = pickletPoses.into(frameOf(line, slid), point);
      pinning = false;
      $('told').hidden = true;
      edit(null, () => {
        setPivot(line.layer, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
        line.changed = true;
      });
      event.preventDefault();
      return;
    }
    if (trying) {
      if (event.target.id !== 'thumb') return;
      drag = { kind: 'try', point, slid, way: thumbNow().way };
    } else {
      const line = handle ? chosenLine() : layerAt(point);
      if (!line) {
        choose(null);
        return;
      }
      if (line.id !== chosen) choose(line.id);
      if (posed(line.layer)) {
        settle();
        drawPage();
      }
      // A handle stays with its own end, which may be on something that has turned since.
      const seen = handle && !posed(line.layer) ? Number(t) : slid;
      drag = {
        kind: handle || 'move',
        // A layer that has moved apart follows the switch; its pins move their own end.
        which: which || moves,
        id: line.id,
        point,
        layer: structuredClone(line.layer),
        around: frameAround(line, seen),
        middle: pickletPoses.out(frameOf(line, seen), pivotOf(line.layer)),
        before: state(),
        textBefore: textOf(),
        turned: 0,
        angle: null,
      };
      if (handle === 'turn') drag.angle = angleTo(drag.middle, point);
    }
    drag.pointer = event.pointerId;
    event.preventDefault();
    $('stage').focus({ preventScroll: true });
    $('stage').setPointerCapture(event.pointerId);
  });

  const angleTo = (middle, point) => (Math.atan2(point.y - middle.y, point.x - middle.x) * 180) / Math.PI;

  $('stage').addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    if (drag.kind === 'try') {
      const at = pointOnPage(event);
      const { x, y } = drag.way;
      const along = (at.x - drag.point.x) * x + (at.y - drag.point.y) * y;
      slide(drag.slid + along / (x * x + y * y));
      return;
    }
    const line = lineOf(drag.id);
    const point = pointOnPage(event);
    if (drag.kind === 'turn') {
      const angle = angleTo(drag.middle, point);
      // The short way round, so that going past the half turn carries on.
      drag.turned += ((angle - drag.angle + 540) % 360) - 180;
      drag.angle = angle;
    }
    const [dx, dy] = [Math.round(point.x - drag.point.x), Math.round(point.y - drag.point.y)];
    // The way the picture it is on is turned, a move across the page is another way for it.
    const by = pickletPoses.spin({ x: dx, y: dy }, -drag.around.turn);
    const act =
      drag.kind === 'turn'
        ? at => {
            const turn = at.turn + drag.turned;
            return { ...at, turn: event.shiftKey ? Math.round(turn / 15) * 15 : Math.round(turn) };
          }
        : shift(by.x, by.y);
    // A press that never moves leaves the line as it was written.
    if (dx !== 0 || dy !== 0 || drag.moved) {
      drag.moved = true;
      line.layer = structuredClone(drag.layer);
      if (posed(line.layer)) changePose(line.layer, act);
      else change(line.layer, drag.which, act);
      line.changed = true;
      pinParents();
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
      if (slid < 1 || layers().some(layer => layer.onward)) springBack();
      return;
    }
    const line = lineOf(id);
    for (const other of lines) if (other.changed) write(other);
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
    drawMarks();
    markPose();
    if (chosenLine()) drawFields();
  }

  $('stage').addEventListener('keydown', event => {
    const far = event.shiftKey ? 10 : 1;
    const by = { ArrowLeft: [-far, 0], ArrowRight: [far, 0], ArrowUp: [0, -far], ArrowDown: [0, far] };
    const line = chosenLine();
    if (!by[event.key] || !line || trying || drag || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const own = posed(line.layer);
    if (own) settle();
    const [x, y] = by[event.key];
    const way = pickletPoses.spin({ x, y }, -frameAround(line, slid).turn);
    edit(`${line.id} nudge ${own ? `${reach} ${slid}` : moves}`, () => {
      if (own) changePose(line.layer, shift(way.x, way.y));
      else change(line.layer, moves, shift(way.x, way.y));
      line.changed = true;
    });
    say(line);
  });

  function say({ layer }) {
    const [start, end] = placesOf(layer);
    if (posed(layer)) {
      const now = placeAt(layer, slid);
      $('said').textContent = `${layer.image}, pose ${poseNow() + 1}: ${now.x}, ${now.y}, turned ${now.turn}`;
      return;
    }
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

  for (const input of document.getElementsByName('reach')) {
    input.onchange = () => {
      reach = input.value;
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
    settle();
    edit(null, () => {
      // What was pinned to it stays where it is, loose.
      for (const child of childrenOf(line)) pinTo(child, '');
      lines = lines.filter(other => other !== line);
      chosen = near ? near.id : null;
    });
  }

  /** Add layers in front of the chosen one, or in front of everything. */
  function insert(layers) {
    if (layers.length === 0) return;
    // The name wouldn't say which of two alike the others are on.
    const taken = layers.find(({ image }) => lines.some(line => line.layer?.on === image));
    if (taken && lines.some(line => line.layer?.image === taken.image)) {
      tell(`There can only be one ${taken.image} here, because other pictures are pinned to it.`);
      return;
    }
    edit(null, () => {
      const line = chosenLine();
      const at = line ? lines.indexOf(line) + 1 : lines.length;
      const added = layers.map(layer => ({ id: nextId++, text: pickletNotation.write(layer), layer }));
      lines.splice(at, 0, ...added);
      // An empty block is one blank line, which a layer takes the place of.
      if (lines.every(other => other.layer || other.frames || other.text === '')) {
        lines = lines.filter(other => other.layer || other.frames);
      }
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
  /** A layer goes with everything pinned to it, in the page's order. */
  function copyOf(line) {
    const going = withChildren(line);
    return lines.filter(other => going.has(other)).map(other => other.text).join('\n');
  }
  document.addEventListener('copy', event => {
    const line = chosenLine();
    if (inField() || !line) return;
    copied = copyOf(line);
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
    if (read.some(line => line.error)) {
      tell('What was copied is not a layer.');
      return;
    }
    insert(read.flatMap(line => (line.layer ? [line.layer] : [])));
  }
  $('copy').onclick = () => {
    copied = copyOf(chosenLine());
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
      } else if (pinning) {
        pinning = false;
        $('told').hidden = true;
        draw();
      } else if (trying) $('try').click();
    } else if (poseCount() && !trying && (event.key === 'PageUp' || event.key === 'PageDown')) {
      event.preventDefault();
      goTo(poseNow() + (event.key === 'PageDown' ? 1 : -1));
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
    const wrong = read.find(line => line.error);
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
    pinning = false;
    // The same lines sent again, for a new look or new pictures, keep their undo.
    if (!same) {
      lines = read.map(({ text, layer, frames }) => ({ id: nextId++, text, layer, frames }));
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
