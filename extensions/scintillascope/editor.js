/* global ScintillascopeParse, ScintillascopeWrite, Scintillascope */
/**
 * The visual editor for a `scintillascope` block. The app runs it in a fenced
 * frame over the chapter's text and gives it one block and the book's pictures;
 * docs/EXTENSIONS.md has the messages. The block is read by parse.js, painted by
 * engine.js and changed by write.js, a line at a time, so the editor, the page
 * and the text can't disagree.
 *
 * The painting here is always what the block paints by the time shown: a change
 * paints it again from the start, out of sight, and then takes the old one's
 * place. Nothing is shown half painted, and the picture changes at most six
 * times a second, so that dragging a slider can't make it flash.
 */

/** The longest side of the painting here, in pixels. Marks are shares of the page, so it paints the same smaller. */
const LONGEST = 900;
/** The least time between one finished painting and the next taking its place. */
const SWAP_MS = 170;
const SPEEDS = [0.3, 0.7, 1.1, 1.3, 1.7, 1.9, 2.3, 2.9, 3.1, 3.7];
const LETTERS = 'abcdefghijklmnopqrstuvwyz';
const CHANNELS = ['red', 'green', 'blue'];
/** The swatch that comes with the extension, and how many rows it has. */
const OURS = { file: /(^|\/)scintillascope-swatch-rows\.png$/, rows: 24 };

const MARKUP = `
<div class="bar">
  <button type="button" id="done" class="main">Done</button>
  <span class="group">
    <button type="button" id="undo">Undo</button>
    <button type="button" id="redo">Redo</button>
  </span>
  <span class="group">
    <button type="button" id="play">Play</button>
    <button type="button" id="restart" title="Paint again from nothing">Start again</button>
  </span>
</div>
<div class="work">
  <div class="view">
    <div id="stage">
      <div id="page" hidden>
        <canvas id="paint" role="img"></canvas>
        <div id="here" hidden></div>
      </div>
      <div id="guide" hidden>
        <h2 id="guide-title"></h2>
        <ul id="needs"></ul>
        <button type="button" id="begin" class="main" hidden>Start with a simple painting</button>
      </div>
      <div id="busy" hidden>Painting…</div>
    </div>
    <div class="slide">
      <label for="time">Time</label>
      <input type="range" id="time" min="0" max="600" step="1" value="0">
      <output id="clock" for="time">0:00</output>
      <button type="button" id="still" title="Jump to the picture that print shows">Go to the still</button>
    </div>
    <p id="note" role="status"></p>
  </div>
  <div class="side">
    <fieldset class="switch tabs">
      <legend class="unseen">Show</legend>
      <label><input type="radio" name="tab" value="painting" checked><span>Painting</span></label>
      <label><input type="radio" name="tab" value="oscillators"><span>Oscillators</span></label>
      <label><input type="radio" name="tab" value="brushes"><span>Brushes</span></label>
    </fieldset>
    <p id="said" role="status" hidden></p>
    <form id="painting" class="tab">
      <label class="wide">Title, for screen readers <input type="text" data-setting="title"></label>
      <label class="wide">Swatch <select data-setting="swatch"></select></label>
      <div class="row"><b id="l-rows">Its rows</b>
        <input type="number" min="0" max="500" step="1" data-setting="rows" aria-labelledby="l-rows">
        <small>For a swatch drawn as rows. 0 for a picture that oscillators circle over.</small></div>
      <div class="row"><b id="l-background">Background</b>
        <input type="color" data-setting="background" aria-labelledby="l-background"></div>
      <div class="row"><b id="l-turn">Turn</b>
        <input type="range" min="5" max="600" step="5" data-setting="turn" data-part="range" aria-labelledby="l-turn">
        <input type="number" min="1" max="600" step="any" data-setting="turn" aria-labelledby="l-turn"> <span>s</span>
        <small>How long a turn takes at speed 1. Longer is slower.</small></div>
      <div class="row"><b id="l-marks">Marks</b>
        <input type="range" min="1" max="60" step="1" data-setting="marks" data-part="range" aria-labelledby="l-marks">
        <input type="number" min="0.1" max="60" step="any" data-setting="marks" aria-labelledby="l-marks">
        <small>How many each brush makes in a second. More run together.</small></div>
      <div class="row"><b id="l-still">Still</b>
        <input type="range" min="5" max="600" step="5" data-setting="still" data-part="range" aria-labelledby="l-still">
        <input type="number" min="1" max="600" step="any" data-setting="still" aria-labelledby="l-still"> <span>s</span>
        <small>How far in the picture for print is taken. The page starts from it.</small></div>
      <div class="row"><label class="tick"><input type="checkbox" data-setting="autoplay"> Starts by itself for everyone</label>
        <small>Even for readers who ask for less motion. They can still pause it.</small></div>
    </form>
    <div id="oscillators" class="tab" hidden>
      <div class="over"><canvas id="swatch" width="512" height="512" role="img" aria-label="The swatch, with the place each oscillator is reading"></canvas></div>
      <div id="rings"></div>
      <div class="tools"><button type="button" id="add-oscillator">Add an oscillator</button></div>
    </div>
    <div id="brushes" class="tab" hidden>
      <div class="tools">
        <button type="button" id="add-disc">Add a disc</button>
        <button type="button" id="add-sprite">Add a sprite</button>
        <button type="button" id="copy">Duplicate</button>
        <button type="button" id="up">Earlier</button>
        <button type="button" id="down">Later</button>
        <button type="button" id="mute" aria-pressed="false" title="Leave this brush out of the painting here. The book still has it.">Mute</button>
        <button type="button" id="solo" aria-pressed="false" title="Paint only this brush here. The book still has them all.">Solo</button>
        <button type="button" id="remove">Remove</button>
      </div>
      <div id="list" tabindex="0" role="listbox" aria-label="Brushes, in the order they paint. Up and down choose, with Alt they move the brush, Delete removes it."></div>
      <form id="fields" hidden></form>
    </div>
  </div>
</div>`;

/** Called by the app once the scripts are loaded. @param {MessagePort} port */
// eslint-disable-next-line no-unused-vars
function startEditor(port) {
  const { parse } = ScintillascopeParse;
  const W = ScintillascopeWrite;
  const { Painting, sample, POINTS } = Scintillascope;
  document.body.innerHTML = MARKUP;
  const $ = id => document.getElementById(id);
  const esc = text => String(text).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  /** The page being edited: { number, size, images }. */
  let page = null;
  /** The block, and what parse.js makes of it: { def, problems, where }. */
  let text = '';
  let read = null;
  let tab = 'painting';
  let chosen = 0; // a brush, by its place in the block
  /** Brushes left out of the painting here, or painted alone. Never written. */
  let muted = new Set();
  let solo = new Set();
  /** The brush whose red, green and blue are shown apart, though one value would say the same. */
  let apart = null;
  /** The oscillator being removed, while the author chooses what its brushes read instead. */
  let removing = null;
  /** The oscillator whose controls have the keyboard. */
  let lit = null;
  let undone = [];
  let done = [];
  let lastKey = null;
  let lastTime = 0;
  let typing = null;

  // ---- The book's pictures --------------------------------------------------

  /** By href: { img, missing, broken, pixels }. They outlive the page. */
  const pictures = new Map();

  function picture(href) {
    let known = pictures.get(href);
    if (known && (known.broken || !known.missing || !page.images.some(image => image.href === href))) return known;
    known = { img: null, missing: !page.images.some(image => image.href === href), pixels: null };
    pictures.set(href, known);
    if (!known.missing) port.postMessage({ type: 'want-image', href });
    return known;
  }

  function received({ href, mediaType, bytes }) {
    const known = pictures.get(href);
    if (!known || known.img) return;
    const url = URL.createObjectURL(new Blob([bytes], { type: mediaType }));
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      known.img = img;
      repaint();
      fieldsKey = '';
      draw();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      // Not asked for again until the page is next sent, or it would be asked for forever.
      known.missing = known.broken = true;
      repaint();
    };
    img.src = url;
  }

  function pixelsOf(known) {
    if (!known.pixels) {
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width: known.img.naturalWidth, height: known.img.naturalHeight });
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(known.img, 0, 0);
      known.pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    }
    return known.pixels;
  }

  // ---- Painting -------------------------------------------------------------

  const paint = $('paint');
  const context = paint.getContext('2d');
  const spare = document.createElement('canvas');
  const spareContext = spare.getContext('2d');

  let seconds = 0; // how far into the painting
  let playing = false;
  let previous = null;
  /** The painting on show, and the one being made to take its place. */
  let live = null;
  let job = null;
  let stale = false;
  let swapped = 0;
  /** The colours each oscillator reads in a turn, and a painting of every brush, for the readings. */
  let rings = null;
  let probe = null;
  /** What is in the way of painting, for the author to put right. */
  let needs = [];

  const repaint = () => (stale = true);
  const shown = () => read.def.brushes.filter((brush, i) => (solo.size ? solo.has(i) : !muted.has(i)));

  /** Get ready to paint the block as it now is: what its oscillators read, its sheets, and what is missing. */
  function prepare() {
    const { def, problems } = read;
    rings = probe = null;
    needs = problems.map(({ line, message }) =>
      line ? `Line ${line}: ${message}` : /swatch/.test(message) ? 'Choose a swatch, under Painting.' : 'Add a brush, under Brushes.'
    );
    if (!page.images.length) needs.unshift('The book has no pictures yet. A painting needs one for its swatch.');
    const names = [...new Set([def.swatch, ...def.brushes.flatMap(brush => brush.sheet || [])])].filter(Boolean);
    const known = names.map(picture);
    names.forEach((name, i) => known[i].missing && needs.push(`There is no picture ${name} in the book, or it can't be read.`));
    const swatch = def.swatch && pictures.get(def.swatch);
    if (swatch && swatch.img) rings = sample(pixelsOf(swatch), def);
    if (needs.length) return null;
    if (known.some(({ img }) => !img)) return (needs = ['Fetching the pictures…']) && null;
    const sheets = Object.fromEntries(names.map((name, i) => [name, known[i].img]));
    probe = new Painting(def, rings, sheets);
    return new Painting({ ...def, brushes: shown() }, rings, sheets);
  }

  function begin() {
    stale = false;
    const painting = prepare();
    if (!painting) {
      live = job = null;
    } else {
      painting.clear(spareContext, spare.width, spare.height);
      job = { painting, target: Math.floor(seconds * read.def.marks), began: performance.now() };
    }
    drawStage();
    if (tab === 'oscillators') drawOscillators();
  }

  /** Paint for a few milliseconds, and show the painting when it is finished. */
  function work(now) {
    const { painting, target } = job;
    const until = performance.now() + 12;
    while (painting.step < target && performance.now() < until) {
      painting.paint(spareContext, spare.width, spare.height, Math.min(40, target - painting.step));
    }
    $('busy').hidden = performance.now() - job.began < 400;
    if (painting.step < target || now - swapped < SWAP_MS) return;
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
    context.drawImage(spare, 0, 0);
    [live, job, swapped, previous] = [painting, null, now, null];
    $('busy').hidden = true;
    drawStage();
  }

  let drawn = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!read) return;
    if (stale) begin();
    if (job) work(now);
    else if (live && playing) {
      // As player.js does: after a wait, such as a hidden tab, it carries on instead of catching up.
      if (previous !== null) seconds += Math.min(100, now - previous) / 1000;
      previous = now;
      const steps = Math.floor(seconds * read.def.marks) - live.step;
      if (steps > 0) live.paint(context, paint.width, paint.height, steps);
    }
    if (now - drawn > 100) {
      drawn = now;
      drawNow();
    }
  }

  function setPlaying(on) {
    playing = on;
    previous = null;
    $('play').textContent = on ? 'Pause' : 'Play';
  }

  function goTo(time) {
    seconds = time;
    previous = null;
    repaint();
  }

  /** The canvases take the page's shape, and the painting fits the room it has. */
  function sizePage() {
    const { width, height } = page.size || { width: 600, height: 800 };
    const shrink = Math.min(1, LONGEST / Math.max(width, height));
    const [wide, high] = [Math.round(width * shrink), Math.round(height * shrink)];
    if (paint.width !== wide || paint.height !== high) {
      for (const canvas of [paint, spare]) Object.assign(canvas, { width: wide, height: high });
      live = null;
      repaint();
    }
    fit();
  }

  function fit() {
    const room = $('stage').getBoundingClientRect();
    const scale = Math.min((room.width - 16) / paint.width, (room.height - 16) / paint.height);
    if (!(scale > 0)) return;
    Object.assign($('page').style, { width: `${paint.width * scale}px`, height: `${paint.height * scale}px` });
  }

  // ---- Changes, and undoing them --------------------------------------------

  const state = () => ({ text, chosen, muted: [...muted], solo: [...solo] });

  function say(message) {
    $('said').textContent = message;
    $('said').hidden = !message;
  }

  /**
   * Make a change: one step of undo, or part of the last when `key` repeats.
   * A change parse.js can't follow isn't made, and its reason is shown.
   * @returns {boolean} whether the block is now `next`
   */
  function edit(key, next, then) {
    if (next === text) return true;
    const parsed = parse(next);
    const bad = parsed.where.kinds.indexOf('bad');
    if (bad > -1) {
      say((parsed.problems.find(problem => problem.line === bad + 1) || {}).message || 'That can’t be written in the block.');
      return false;
    }
    const now = Date.now();
    if (!(key !== null && key === lastKey && now - lastTime < 1500)) done.push(state());
    [undone, lastKey, lastTime] = [[], key, now];
    [text, read] = [next, parsed];
    if (then) then();
    chosen = Math.max(0, Math.min(chosen, read.def.brushes.length - 1));
    changed();
    return true;
  }

  function changed() {
    say('');
    port.postMessage({ type: 'change', page: page.number, text });
    begin();
    draw();
  }

  function step(from, to) {
    if (from.length === 0) return;
    to.push(state());
    const back = from.pop();
    ({ text, chosen } = back);
    [muted, solo, read, lastKey, typing, removing] = [new Set(back.muted), new Set(back.solo), parse(back.text), null, null, null];
    changed();
  }
  const undo = () => step(done, undone);
  const redo = () => step(undone, done);

  /** Mute and solo follow their brushes when the brushes move: `to` gives each one's new place, or null. */
  function renumber(to) {
    const moved = set => new Set([...set].map(to).filter(i => i !== null));
    [muted, solo] = [moved(muted), moved(solo)];
  }

  // ---- Values ---------------------------------------------------------------

  const brushNow = () => read.def.brushes[chosen];
  const SPRITE_DEFAULTS = { frame: 1, angle: 0, opacity: 1 };

  /** One value of the chosen brush: "size", or "at.1" for the second of several. */
  function valueAt(brush, path) {
    const [key, at] = path.split('.');
    const whole = brush[key];
    if (whole === null || whole === undefined) return null;
    if (at === undefined) return key === 'colour' ? whole[0] : whole;
    return whole[at] === undefined ? null : whole[at];
  }

  /** Put a value in the chosen brush. The values beside it that the block hasn't got yet start in the middle. */
  function setValue(path, to, part) {
    const brush = brushNow();
    const [key, at] = path.split('.');
    let whole = to;
    if (key === 'colour' && at === undefined && typeof to === 'object') whole = CHANNELS.map((_, channel) => ({ ...to, channel }));
    else if (key === 'colour' && at === undefined) whole = [to, to, to];
    else if (at !== undefined) {
      whole = (brush[key] || (key === 'colour' ? [1, 1, 1] : key === 'size' ? [0.2] : [0.5, 0.5])).slice();
      whole[at] = to;
    }
    return edit(`${chosen}/${path}/${part}`, W.setProperty(text, chosen, key, whole));
  }

  const RANGES = {
    at: { max: 1, step: 0.01 },
    size: { max: 1, step: 0.005 },
    colour: { max: 1, step: 0.01 },
    opacity: { max: 1, step: 0.01 },
    angle: { max: 1, step: 0.01 },
    pivot: { max: 1, step: 0.01 },
  };

  /** The controls for one value: where it comes from, then a number, or how an oscillator's reading is used. */
  function control(path, label, value, { whole = false } = {}) {
    const [key] = path.split('.');
    const brush = brushNow();
    const frames = key === 'frame' ? brush.grid[0] * brush.grid[1] : 0;
    const { max, step } = frames ? { max: frames, step: 1 } : RANGES[key];
    const driven = value !== null && typeof value === 'object';
    const names = read.def.oscillators.map(o => o.name);
    const from = [
      value === null ? '<option value="-">not set</option>' : '',
      whole ? '' : `<option value="">${frames ? 'one frame' : 'a number'}</option>`,
      ...names.map(name => `<option value="${name}">${whole ? `${name}’s colour` : name}</option>`),
      driven && !names.includes(value.from) ? `<option value="${value.from}">${value.from}, which is missing</option>` : '',
    ].join('');
    const at = `data-v="${path}"`;
    let rest = '';
    if (driven) {
      rest =
        (whole ? '' : `<select ${at} data-part="channel" aria-label="${label} reads its">${CHANNELS.map((name, i) => `<option value="${i}">${name}</option>`).join('')}</select>`) +
        `<label class="tick"><input type="checkbox" ${at} data-part="flip"> flip</label>` +
        `<span class="pair"><label>× <input type="number" min="0" step="${frames ? 0.05 : step}" ${at} data-part="times" aria-label="${label}: times"></label>` +
        `<label>+ <input type="number" min="0" step="${frames ? 0.05 : step}" ${at} data-part="plus" aria-label="${label}: plus"></label></span>`;
    } else if (value !== null) {
      rest =
        `<input type="range" min="${frames ? 1 : 0}" max="${max}" step="${step}" ${at} data-part="range" aria-label="${label}">` +
        `<input type="number" min="${frames ? 1 : 0}" ${frames ? `max="${max}"` : ''} step="${step}" ${at} data-part="number" aria-label="${label}">`;
    }
    // Beside the name, what an oscillator is giving it at this moment.
    const now = driven ? `<span class="now" data-now="${path}" aria-hidden="true"><i></i><span></span></span>` : '';
    return `<div class="value" role="group" aria-label="${label}"><div class="head"><b>${label}</b>${now}</div>
      <div class="row"><select ${at} data-part="from" aria-label="${label} comes from">${from}</select>${rest}</div></div>`;
  }

  /** Fill the controls that `control` made. A number being typed is left alone. */
  function fillValues() {
    const brush = brushNow();
    for (const input of $('fields').querySelectorAll('[data-v]')) {
      const value = valueAt(brush, input.dataset.v);
      const { part } = input.dataset;
      const driven = value !== null && typeof value === 'object';
      if (part === 'from') input.value = value === null ? '-' : driven ? value.from : '';
      else if (part === 'flip') input.checked = driven && value.flip;
      else if (input === typing && input === document.activeElement) continue;
      else if (part === 'channel') input.value = value.channel;
      else if (part === 'times' || part === 'plus') input.value = W.num(value[part]);
      else input.value = W.num(value);
    }
  }

  function changeValue(target) {
    const { v: path, part } = target.dataset;
    const [key] = path.split('.');
    const value = valueAt(brushNow(), path);
    const driven = value !== null && typeof value === 'object';
    const n = Number(target.value);
    const isNumber = target.value !== '' && Number.isFinite(n) && n >= 0;
    let to;
    if (part === 'from' && target.value === '-') return true;
    if (part === 'from' && target.value === '') {
      // The middle of what the oscillator gave, or the first frame.
      to = key === 'frame' ? 1 : driven ? Math.round((value.times / 2 + value.plus) * 100) / 100 : 0.5;
    } else if (part === 'from') {
      // A number becomes the most the oscillator gives, so the mark starts no bigger than it was.
      const times = typeof value === 'number' && value > 0 && key !== 'frame' && key !== 'colour' ? value : 1;
      to = driven ? { ...value, from: target.value } : { from: target.value, channel: 0, flip: false, times, plus: 0 };
    } else if (part === 'flip') to = { ...value, flip: target.checked };
    else if (part === 'channel') to = { ...value, channel: n };
    else if (!isNumber) return false;
    else if (part === 'times' || part === 'plus') to = { ...value, [part]: n };
    else if (key === 'frame' && !(Number.isInteger(n) && n >= 1 && n <= brushNow().grid[0] * brushNow().grid[1])) return false;
    else to = n;
    return setValue(path, to, part === 'range' ? 'number' : part);
  }

  // ---- Drawing --------------------------------------------------------------

  let fieldsKey = '';
  let ringsKey = '';

  const flag = (input, wrong) => (wrong ? input.setAttribute('aria-invalid', 'true') : input.removeAttribute('aria-invalid'));

  /** Replace what a part of the editor holds, keeping the keyboard where it was, or putting it on `nearby`. */
  function rebuild(holder, html, nearby) {
    const active = holder.contains(document.activeElement) && document.activeElement;
    const key = active && ['v', 'o', 'part', 'f', 'frame'].map(name => active.dataset[name]).join('/');
    holder.innerHTML = html;
    if (!active) return;
    const again = [...holder.querySelectorAll('input, select, button')].find(
      el => ['v', 'o', 'part', 'f', 'frame'].map(name => el.dataset[name]).join('/') === key
    );
    (again || nearby).focus();
  }

  function draw() {
    if (!page || !read) return;
    const { def } = read;
    $('undo').disabled = done.length === 0;
    $('redo').disabled = undone.length === 0;
    for (const section of document.querySelectorAll('.tab')) section.hidden = section.id !== tab;
    drawStage();
    drawSettings();
    if (tab === 'oscillators') drawOscillators();
    if (tab === 'brushes') {
      drawList();
      drawFields();
    }
    const brush = def.brushes[chosen];
    const some = !!brush;
    for (const id of ['copy', 'mute', 'solo', 'remove']) $(id).disabled = !some;
    $('up').disabled = !some || chosen === 0;
    $('down').disabled = !some || chosen === def.brushes.length - 1;
    $('mute').setAttribute('aria-pressed', String(muted.has(chosen)));
    $('solo').setAttribute('aria-pressed', String(solo.has(chosen)));
    $('still').textContent = `Go to the still, ${clock(def.still)}`;
    drawNow();
  }

  const clock = time => `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;

  function drawStage() {
    const { def } = read;
    const painted = !!(live || job);
    const empty = !def.oscillators.length && !def.brushes.length;
    $('page').hidden = !live;
    $('guide').hidden = painted;
    if (!painted) {
      $('guide-title').textContent = empty ? 'Nothing here yet' : needs[0] === 'Fetching the pictures…' ? '' : 'Not painting yet';
      $('needs').replaceChildren(
        ...needs.map(need => {
          const item = document.createElement('li');
          item.textContent = need;
          return item;
        })
      );
      $('begin').hidden = !(empty && page.images.length);
    }
    paint.setAttribute('aria-label', `The painting${def.title ? `, ${def.title}` : ''}`);
    const count = shown().length;
    const notes = [];
    if (!page.size) notes.push('This book has no fixed page size, so the painting won’t show in it. It is drawn here as 3 by 4.');
    if (count < def.brushes.length) notes.push(`Painting ${count} of ${def.brushes.length} brushes here. The book has them all.`);
    if ($('note').textContent !== notes.join(' ')) $('note').textContent = notes.join(' ');
    fit();
  }

  function drawSettings() {
    const { def } = read;
    const hrefs = page.images.map(image => image.href);
    const options = [
      def.swatch ? '' : '<option value="">Choose a picture…</option>',
      def.swatch && !hrefs.includes(def.swatch) ? `<option value="${esc(def.swatch)}">${esc(def.swatch)}, which is not in the book</option>` : '',
      ...hrefs.map(href => `<option value="${esc(href)}">${esc(href)}</option>`),
    ].join('');
    const select = $('painting').querySelector('select');
    if (select.dataset.made !== options) {
      select.innerHTML = options;
      select.dataset.made = options;
    }
    for (const input of $('painting').querySelectorAll('[data-setting]')) {
      if (input === typing && input === document.activeElement) continue;
      const value = def[input.dataset.setting];
      if (input.type === 'checkbox') {
        input.checked = value === 'always';
        continue;
      }
      input.value = typeof value === 'number' ? W.num(value) : value;
    }
  }

  const uses = name => read.def.brushes.reduce((sum, brush) => sum + JSON.stringify(brush).split(`"from":"${name}"`).length - 1, 0);

  function drawOscillators() {
    const { def } = read;
    const free = [...LETTERS].filter(letter => !def.oscillators.some(o => o.name === letter));
    const key = JSON.stringify([def.oscillators.map(o => [o.name, uses(o.name), Boolean(o.row)]), Boolean(def.rows), removing]);
    if (key !== ringsKey) {
      ringsKey = key;
      rebuild(
        $('rings'),
        def.oscillators
          .map(({ name, row }, i) => {
            const at = `data-o="${i}"`;
            const used = uses(name);
            const others = def.oscillators.filter(o => o.name !== name);
            const asking =
              removing === i
                ? `<div class="row ask" role="group" aria-label="Remove ${name}">
                    <label>What reads ${name} can read <select ${at} data-part="instead">${others.map(o => `<option value="${o.name}">${o.name}</option>`).join('')}<option value="">a number</option></select> instead.</label>
                    <button type="button" ${at} data-part="confirm">Remove ${name}</button>
                    <button type="button" ${at} data-part="cancel">Keep it</button></div>`
                : '';
            return `<fieldset class="osc" ${at}><legend><span class="chip" data-chip="${name}"></span> Oscillator ${name}</legend>
              <div class="row">
                <label>Name <select ${at} data-part="name">${[name, ...free].map(letter => `<option>${letter}</option>`).join('')}</select></label>
                ${row || def.rows ? `<label>Reads <select ${at} data-part="kind"><option value="row">a row</option><option value="ring">a ring</option></select></label>` : ''}
                ${row ? `<label>Row <input type="number" min="1" step="1" ${at} data-part="row"></label>` : `<label>Ring <input type="number" min="0" max="512" step="1" ${at} data-part="ring"></label>`}
                <label>Speed <input type="number" step="0.1" ${at} data-part="speed"></label>
                <label>Start <input type="number" step="5" ${at} data-part="start"> °</label>
                ${row ? '' : `<span class="pair" role="group" aria-label="Centre">Centre <input type="number" min="0" max="512" step="1" ${at} data-part="cx" aria-label="Centre, across">
                  <input type="number" min="0" max="512" step="1" ${at} data-part="cy" aria-label="Centre, down"></span>`}
              </div>
              <div class="strip"><canvas width="256" height="1" data-strip="${name}"></canvas><i data-head="${name}"></i></div>
              <div class="row"><small>${used ? `Read by ${used} value${used > 1 ? 's' : ''}` : 'Nothing reads it yet'}</small>
                <button type="button" ${at} data-part="remove" aria-label="Remove oscillator ${name}">Remove</button></div>
              ${asking}</fieldset>`;
          })
          .join('') || '<p class="quiet">No oscillators yet. Each travels over the swatch, reading the colour beneath it.</p>',
        $('add-oscillator')
      );
    }
    for (const input of $('rings').querySelectorAll('input, select[data-part="name"], select[data-part="kind"]')) {
      if (input === typing && input === document.activeElement) continue;
      const o = def.oscillators[input.dataset.o];
      const { part } = input.dataset;
      input.value = part === 'cx' ? o.centre[0] : part === 'cy' ? o.centre[1] : part === 'kind' ? (o.row ? 'row' : 'ring') : o[part];
      if (part === 'row' && def.rows) input.max = def.rows;
    }
    for (const canvas of $('rings').querySelectorAll('[data-strip]')) {
      const ring = rings && rings[canvas.dataset.strip];
      const strip = canvas.getContext('2d');
      const data = strip.createImageData(256, 1);
      for (let x = 0; x < 256; x++) {
        const from = Math.floor((x / 256) * POINTS) * 3;
        data.data.set(ring ? [ring[from], ring[from + 1], ring[from + 2], 255] : [0, 0, 0, 0], x * 4);
      }
      strip.putImageData(data, 0, 0);
    }
    $('add-oscillator').disabled = free.length === 0;
  }

  const brushName = (brush, i) => `${i + 1}. ${brush.kind === 'disc' ? 'Disc' : `Sprite${brush.sheet ? `, ${brush.sheet.split('/').pop()}` : ''}`}`;

  function drawList() {
    const { def } = read;
    const list = $('list');
    list.replaceChildren(
      ...def.brushes.map((brush, i) => {
        const row = document.createElement('div');
        row.id = `brush-${i}`;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(i === chosen));
        const name = document.createElement('span');
        name.textContent = brushName(brush, i);
        const note = document.createElement('small');
        note.textContent = solo.has(i) ? 'solo' : muted.has(i) ? 'muted' : solo.size ? 'not painted here' : '';
        row.classList.toggle('left-out', !(solo.size ? solo.has(i) : !muted.has(i)));
        row.append(name, note);
        return row;
      })
    );
    if (!def.brushes.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No brushes yet. A disc is a solid circle; a sprite is a picture from the book.';
      list.append(empty);
      list.removeAttribute('aria-activedescendant');
    } else list.setAttribute('aria-activedescendant', `brush-${chosen}`);
  }

  /** The most a value can come to. */
  const most = value => (typeof value === 'number' ? value : value ? value.times + value.plus : 0);

  function colourMode(brush) {
    if (!brush.colour) return 'whole';
    if (apart === chosen) return 'apart';
    if (brush.colour.every(v => typeof v === 'number')) return 'one';
    const [red, ...rest] = brush.colour;
    const alike = typeof red === 'object' && rest.every(v => typeof v === 'object' && v.from === red.from && v.flip === red.flip && v.times === red.times && v.plus === red.plus);
    return alike && brush.colour.every((v, i) => v.channel === i) ? 'whole' : 'apart';
  }

  const hex = values => `#${values.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`;

  function drawFields() {
    const brush = brushNow();
    const fields = $('fields');
    fields.hidden = !brush;
    if (!brush) return (fieldsKey = '');
    const { def } = read;
    const hrefs = page.images.map(image => image.href);
    const mode = brush.kind === 'disc' ? colourMode(brush) : '';
    const kindOf = value => (value === null ? 'n' : typeof value === 'object' ? `o${value.from}` : 'f');
    const erases = brush.blend === 'destination-out';
    const key = JSON.stringify([chosen, brush.kind, erases, mode, brush.sheet, brush.grid, hrefs, def.oscillators.map(o => o.name), Object.values(brush).flat().map(kindOf), typeof brush.frame === 'number' && brush.frame]);
    if (key !== fieldsKey) {
      fieldsKey = key;
      const html = [];
      const blend = `<div class="row"><b id="l-blend">Blend</b><select data-f="blend" aria-labelledby="l-blend">${Object.values(W.BLENDS).map(name => `<option>${name}</option>`).join('')}</select></div>`;
      if (brush.kind === 'sprite') {
        const options = [
          brush.sheet ? '' : '<option value="">Choose a picture…</option>',
          brush.sheet && !hrefs.includes(brush.sheet) ? `<option value="${esc(brush.sheet)}">${esc(brush.sheet)}, which is not in the book</option>` : '',
          ...hrefs.map(href => `<option value="${esc(href)}">${esc(href)}</option>`),
        ].join('');
        html.push(
          `<label class="wide">Sheet <select data-f="sheet">${options}</select></label>`,
          `<div class="row" role="group" aria-label="Frames in the sheet"><b>Frames</b>
            <label><input type="number" min="1" max="64" step="1" data-f="across" aria-label="Frames across"> across</label>
            <label><input type="number" min="1" max="64" step="1" data-f="down" aria-label="Frames down"> down</label></div>`
        );
        if (brush.sheet) {
          html.push(control('frame', 'Frame', valueAt(brush, 'frame')));
          const frames = brush.grid[0] * brush.grid[1];
          if (typeof brush.frame === 'number' && frames > 1 && frames <= 144) {
            html.push(`<div class="frames" role="group" aria-label="Choose a frame" style="--across:${Math.min(brush.grid[0], 8)}">${Array.from({ length: frames }, (_, i) => `<button type="button" data-frame="${i + 1}" aria-pressed="${brush.frame === i + 1}" aria-label="Frame ${i + 1}"><canvas width="48" height="48"></canvas></button>`).join('')}</div>`);
          }
        }
      }
      html.push(control('at.0', 'Across', valueAt(brush, 'at.0')), control('at.1', 'Down', valueAt(brush, 'at.1')));
      if (brush.kind === 'disc') {
        html.push(
          control('size', 'Size', valueAt(brush, 'size'))
        );
      }
      if (brush.kind === 'disc' && !erases) {
        html.push(
          `<div class="row"><b id="l-colour">Colour</b><select data-f="colour-mode" aria-labelledby="l-colour">
            <option value="whole">an oscillator’s colour</option><option value="one">one colour</option><option value="apart">red, green and blue apart</option></select>
            ${mode === 'one' ? '<input type="color" data-f="colour" aria-label="The colour">' : ''}</div>`
        );
        if (mode === 'whole') html.push(control('colour', 'Reads', brush.colour ? brush.colour[0] : null, { whole: true }));
        if (mode === 'apart') html.push(...CHANNELS.map((name, i) => control(`colour.${i}`, name[0].toUpperCase() + name.slice(1), valueAt(brush, `colour.${i}`))));
      } else if (brush.kind === 'sprite') {
        const stretched = brush.size && brush.size.length > 1;
        html.push(
          control('size.0', stretched ? 'Width' : 'Size', valueAt(brush, 'size.0')),
          `<div class="row"><label class="tick"><input type="checkbox" data-f="stretch"> Set its height apart, which stretches it</label></div>`
        );
        if (stretched) html.push(control('size.1', 'Height', valueAt(brush, 'size.1')));
        html.push(control('angle', 'Turned', valueAt(brush, 'angle')), control('pivot.0', 'Pivot across', valueAt(brush, 'pivot.0')), control('pivot.1', 'Pivot down', valueAt(brush, 'pivot.1')));
      }
      html.push(control('opacity', 'Opacity', valueAt(brush, 'opacity')), blend, '<p class="caution" id="caution" hidden>Marks this large and solid can flash as they change, which can cause seizures. Keep them faint, or watch the page before publishing it.</p>');
      rebuild(fields, html.join(''), $('list'));
      drawFrames();
    }
    fillValues();
    const set = (name, value, checked) => {
      const input = fields.querySelector(`[data-f="${name}"]`);
      if (!input || (input === typing && input === document.activeElement)) return;
      if (checked !== undefined) input.checked = checked;
      else input.value = value;
    };
    set('blend', W.BLENDS[brush.blend]);
    if (brush.kind === 'disc') {
      set('colour-mode', mode);
      if (mode === 'one') set('colour', hex(brush.colour));
    } else {
      set('sheet', brush.sheet || '');
      set('across', brush.grid[0]);
      set('down', brush.grid[1]);
      set('stretch', '', !!brush.size && brush.size.length > 1);
    }
    $('caution').hidden = !(most([].concat(brush.size)[0]) >= 0.3 && most(brush.opacity) > 0.1);
  }

  /** A small picture of each frame, on the buttons that choose one. */
  function drawFrames() {
    const brush = brushNow();
    const known = brush.sheet && pictures.get(brush.sheet);
    if (!known || !known.img) return;
    const [across, down] = brush.grid;
    const [wide, high] = [known.img.naturalWidth / across, known.img.naturalHeight / down];
    const scale = Math.min(48 / wide, 48 / high);
    for (const button of $('fields').querySelectorAll('[data-frame]')) {
      const i = button.dataset.frame - 1;
      const small = button.firstChild.getContext('2d');
      small.clearRect(0, 0, 48, 48);
      small.drawImage(known.img, (i % across) * wide, Math.floor(i / across) * high, wide, high, (48 - wide * scale) / 2, (48 - high * scale) / 2, wide * scale, high * scale);
    }
  }

  /** A swatch in rows, each with its number, and where each oscillator is along its row. */
  function drawRows(canvas, picture, def, turns, colourOf) {
    const { rows, oscillators } = def;
    const high = Math.max(4, Math.min(14, 320 / rows));
    canvas.style.height = `${high * rows}px`;
    const sharp = devicePixelRatio || 1;
    const wide = canvas.clientWidth;
    const [w, h] = [Math.round(wide * sharp), Math.round(high * rows * sharp)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    const c = canvas.getContext('2d');
    c.setTransform(sharp, 0, 0, sharp, 0, 0);
    c.clearRect(0, 0, wide, high * rows);
    const left = 24;
    const across = wide - left;
    c.imageSmoothingEnabled = false;
    if (picture && picture.img) c.drawImage(picture.img, left, 0, across, high * rows);
    c.textBaseline = 'middle';
    c.textAlign = 'right';
    c.font = '11px system-ui, sans-serif';
    const styles = getComputedStyle(canvas);
    const every = high >= 11 ? 1 : 5;
    const inUse = new Set(oscillators.map(o => o.row));
    for (let row = 1; row <= rows; row++) {
      if (row % every && !inUse.has(row)) continue;
      c.globalAlpha = inUse.has(row) ? 1 : 0.65;
      c.fillStyle = styles.color;
      c.fillText(row, left - 5, (row - 0.5) * high);
    }
    c.globalAlpha = 1;
    for (const [i, o] of oscillators.entries()) {
      if (!o.row || o.row > rows) continue;
      const top = (o.row - 1) * high;
      if (i === lit) {
        c.strokeStyle = styles.getPropertyValue('--focus') || '#06c';
        c.lineWidth = 3;
        c.strokeRect(left + 1, top, across - 2, high);
      }
      const share = ((turns(o) % 1) + 1) % 1;
      const x = left + share * across;
      c.fillStyle = '#000';
      c.fillRect(x - 2.5, top - 1, 5, high + 2);
      c.fillStyle = colourOf(o);
      c.fillRect(x - 1.5, top, 3, high);
      // The name goes on whichever side of the mark has room.
      c.textAlign = share > 0.5 ? 'right' : 'left';
      c.font = 'bold 13px system-ui, sans-serif';
      c.lineWidth = 3;
      c.strokeStyle = '#000';
      const beside = x + (share > 0.5 ? -5 : 5);
      c.strokeText(o.name, beside, top + high / 2);
      c.fillStyle = '#fff';
      c.fillText(o.name, beside, top + high / 2);
    }
  }

  /** A picture, with each oscillator's ring and where it is on it. */
  function drawRings(canvas, swatch, def, turns, colourOf) {
    canvas.style.height = '';
    if (canvas.width !== 512 || canvas.height !== 512) Object.assign(canvas, { width: 512, height: 512 });
    const c = canvas.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, 512, 512);
    if (swatch && swatch.img) c.drawImage(swatch.img, 0, 0, 512, 512);
    const both = act => [['#000', 5], ['#fff', 2]].forEach(([colour, width]) => (c.strokeStyle = colour, c.lineWidth = width, act()));
    c.font = 'bold 22px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const [i, o] of def.oscillators.entries()) {
      if (o.row) continue;
      const angle = turns(o) * 2 * Math.PI;
      const [x, y] = [o.centre[0] + o.ring * Math.sin(angle), o.centre[1] - o.ring * Math.cos(angle)];
      const ring = () => (c.beginPath(), c.arc(o.centre[0], o.centre[1], o.ring, 0, 2 * Math.PI), c.stroke());
      both(ring);
      // The one whose numbers the keyboard is in stands out from the rest.
      if (i === lit) {
        c.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--focus') || '#06c';
        c.lineWidth = 5;
        ring();
      }
      c.fillStyle = colourOf(o);
      both(() => (c.beginPath(), c.arc(x, y, 11, 0, 2 * Math.PI), c.stroke()));
      c.fill();
      // The name sits inside the ring, where it can't leave the swatch.
      const [tx, ty] = [x - 24 * Math.sin(angle), y + 24 * Math.cos(angle)];
      c.lineWidth = 4;
      c.strokeStyle = '#000';
      c.strokeText(o.name, tx, ty);
      c.fillStyle = '#fff';
      c.fillText(o.name, tx, ty);
    }
  }

  /** What moves with time: the clock, the readings, and the heads on their rows or rings. */
  function drawNow() {
    const { def } = read;
    const time = $('time');
    if (Number(time.value) !== Math.min(600, Math.round(seconds))) time.value = Math.min(600, seconds);
    time.setAttribute('aria-valuetext', `${clock(seconds)} into the painting`);
    $('clock').textContent = clock(seconds);
    const step = seconds * def.marks;
    const readings = probe ? probe.readings(step) : null;
    const turns = o => o.start / 360 + (o.speed * seconds) / def.turn;
    const colourOf = o => (readings && readings[o.name] ? `rgb(${readings[o.name].map(v => Math.round(v * 255)).join(',')})` : '#888');
    if (tab === 'oscillators') {
      for (const o of def.oscillators) {
        const head = $('rings').querySelector(`[data-head="${o.name}"]`);
        if (head) head.style.insetInlineStart = `${((((turns(o) % 1) + 1) % 1) * 100).toFixed(2)}%`;
        const chip = $('rings').querySelector(`[data-chip="${o.name}"]`);
        if (chip) chip.style.background = colourOf(o);
      }
      const swatch = def.swatch && pictures.get(def.swatch);
      $('swatch').classList.toggle('in-rows', def.rows > 0);
      if (def.rows) drawRows($('swatch'), swatch, def, turns, colourOf);
      else drawRings($('swatch'), swatch, def, turns, colourOf);
    }
    const mark = tab === 'brushes' && probe && def.brushes[chosen] ? probe.marks(Math.floor(step))[chosen] : null;
    $('here').hidden = !mark || !live;
    if (!mark) return;
    // Where the chosen brush is marking now, and how big: faint brushes are hard to find.
    const unit = Math.min(paint.width, paint.height);
    const size = mark.sheet ? 0 : mark.size * unit;
    Object.assign($('here').style, {
      left: `${mark.x * 100}%`,
      top: `${mark.y * 100}%`,
      width: `max(14px, ${(size / paint.width) * 100}%)`,
      aspectRatio: '1',
    });
    const now = { 'at.0': mark.x, 'at.1': mark.y, size: mark.size, 'size.0': mark.size[0], 'size.1': mark.size[1], opacity: mark.opacity, angle: mark.angle, frame: mark.frame + 1 };
    if (mark.pivot) Object.assign(now, { 'pivot.0': mark.pivot[0], 'pivot.1': mark.pivot[1] });
    if (mark.colour) mark.colour.forEach((v, i) => (now[`colour.${i}`] = v / 255));
    for (const holder of $('fields').querySelectorAll('[data-now]')) {
      const path = holder.dataset.now;
      const [bar, figure] = holder.children;
      if (path === 'colour') {
        bar.style.width = '100%';
        bar.style.background = `rgb(${mark.colour.join(',')})`;
        figure.textContent = '';
        continue;
      }
      const value = now[path];
      if (value === undefined) continue;
      const [key] = path.split('.');
      const full = key === 'frame' ? mark.grid[0] * mark.grid[1] : 1;
      bar.style.width = `${Math.min(1, Math.max(0, value / full)) * 100}%`;
      figure.textContent = key === 'frame' ? value : value.toFixed(2);
    }
  }

  // ---- The painting's settings ----------------------------------------------

  const swatchWords = (file, rows) => file + (rows ? `, ${rows} row${rows > 1 ? 's' : ''}` : '');

  $('painting').addEventListener('submit', event => event.preventDefault());
  $('painting').addEventListener('input', ({ target }) => {
    const { setting } = target.dataset;
    if (target.tagName === 'INPUT' && target.type !== 'checkbox') typing = target;
    let value = target.value;
    if (setting === 'autoplay') value = target.checked ? 'always' : 'usual';
    else if (setting === 'title') value = value.replace(/(^|\s)#(?=\s|$)/g, '$1').replace(/\s+/g, ' ').trim();
    else if (target.type !== 'color' && setting !== 'swatch') {
      const n = Number(value);
      const top = setting === 'marks' ? 60 : 600;
      if (setting === 'rows') {
        if (value === '' || !(Number.isInteger(n) && n >= 0 && n <= 500) || !read.def.swatch) return flag(target, true);
        return flag(target, !edit('setting/rows', W.setSetting(text, 'swatch', swatchWords(read.def.swatch, n))));
      }
      if (value === '' || !(n > 0 && n <= top)) return flag(target, true);
      value = W.num(n) + (setting === 'marks' ? '' : 's');
    }
    if (setting === 'swatch' && !value) return;
    if (setting === 'swatch') value = swatchWords(value, OURS.file.test(value) ? OURS.rows : read.def.rows);
    flag(target, !edit(`setting/${setting}`, W.setSetting(text, setting, value)));
  });

  // ---- Oscillators ----------------------------------------------------------

  $('rings').addEventListener('focusin', ({ target }) => (lit = target.closest('.osc') ? Number(target.closest('.osc').dataset.o) : null));
  $('rings').addEventListener('focusout', () => (lit = null));

  $('rings').addEventListener('input', ({ target }) => {
    const { o: at, part } = target.dataset;
    if (part === 'instead') return;
    const index = Number(at);
    const o = structuredClone(read.def.oscillators[index]);
    if (target.type === 'number') {
      typing = target;
      const n = Number(target.value);
      if (target.value === '' || !Number.isFinite(n)) return flag(target, true);
      if (part === 'cx') o.centre[0] = n;
      else if (part === 'cy') o.centre[1] = n;
      else o[part] = n;
    } else if (part === 'kind') {
      const { row, ring, centre, ...rest } = o;
      if (target.value === 'row' ? row : ring !== undefined) return;
      const next = target.value === 'row' ? { ...rest, row: 1 } : { ...rest, ring: 225, centre: [256, 256] };
      edit(null, W.setOscillator(text, index, next));
      return;
    } else o.name = target.value;
    flag(target, !edit(`o/${index}/${part}`, W.setOscillator(text, index, o)));
  });

  $('rings').addEventListener('click', ({ target }) => {
    const { o: at, part } = target.dataset;
    if (target.tagName !== 'BUTTON') return;
    const index = Number(at);
    const take = instead => {
      removing = null;
      edit(null, W.removeOscillator(text, index, instead));
      draw();
    };
    if (part === 'remove' && uses(read.def.oscillators[index].name) === 0) take();
    else if (part === 'remove') removing = removing === index ? null : index;
    else if (part === 'cancel') removing = null;
    else if (part === 'confirm') return take($('rings').querySelector('[data-part="instead"]').value);
    draw();
    if (part === 'remove' && removing !== null) $('rings').querySelector('[data-part="instead"]').focus();
  });

  $('add-oscillator').onclick = () => {
    const { oscillators } = read.def;
    const name = [...LETTERS].find(letter => !oscillators.some(o => o.name === letter));
    // A speed no other has: speeds that are different primes take a long time to line up again.
    const speed = SPEEDS.find(n => !oscillators.some(o => Math.abs(o.speed) === n)) || 0.5;
    const { rows } = read.def;
    // The first row nothing reads yet.
    const row = 1 + Math.max(0, Array.from({ length: rows }, (_, i) => i + 1).findIndex(n => !oscillators.some(o => o.row === n)));
    const place = rows ? { row } : { ring: [225, 175, 125, 85, 45][oscillators.length % 5], centre: [256, 256] };
    edit(null, W.addOscillator(text, { name, speed, start: 0, ...place }));
    const made = $('rings').querySelector(`[data-o="${read.def.oscillators.length - 1}"][data-part="${rows ? 'row' : 'ring'}"]`);
    if (made) made.focus();
  };

  // ---- Brushes --------------------------------------------------------------

  function choose(index) {
    chosen = index;
    apart = null;
    draw();
    const row = $(`brush-${chosen}`);
    if (row) row.scrollIntoView({ block: 'nearest' });
  }

  /** A new brush reads the oscillators there are, and starts faint. */
  function addBrush(kind) {
    const [a, b = a] = read.def.oscillators.map(o => o.name);
    const reads = (from, channel = 0) => (from ? { from, channel, flip: false, times: 1, plus: 0 } : 0.5);
    const at = [reads(a), reads(b, a === b ? 1 : 0)];
    const sheet = page.images.map(image => image.href).find(href => href !== read.def.swatch);
    const props =
      kind === 'disc'
        ? [['at', at], ['size', 0.1], ['colour', a ? CHANNELS.map((_, channel) => reads(a, channel)) : [1, 1, 1]], ['opacity', 0.1]]
        : [...(sheet ? [['sheet', { file: sheet, grid: [1, 1] }]] : []), ['at', at], ['size', [0.2]], ['opacity', 0.5]];
    if (edit(null, W.addBrush(text, kind, props))) choose(read.def.brushes.length - 1);
    $('list').focus();
  }
  $('add-disc').onclick = () => addBrush('disc');
  $('add-sprite').onclick = () => addBrush('sprite');

  function move(by) {
    const to = chosen + by;
    if (to < 0 || to >= read.def.brushes.length) return;
    const from = chosen;
    edit(null, W.moveBrush(text, from, by), () => {
      renumber(i => (i === from ? to : i === to ? from : i));
      chosen = to;
    });
  }
  function remove() {
    if (!brushNow()) return;
    const gone = chosen;
    edit(null, W.removeBrush(text, gone), () => renumber(i => (i === gone ? null : i > gone ? i - 1 : i)));
  }
  $('up').onclick = () => move(-1);
  $('down').onclick = () => move(1);
  $('remove').onclick = remove;
  $('copy').onclick = () => {
    const from = chosen;
    edit(null, W.duplicateBrush(text, from), () => {
      renumber(i => (i > from ? i + 1 : i));
      chosen = from + 1;
    });
  };
  for (const [id, set] of [['mute', () => muted], ['solo', () => solo]]) {
    $(id).onclick = () => {
      if (!set().delete(chosen)) set().add(chosen);
      repaint();
      draw();
    };
  }

  $('list').addEventListener('click', event => {
    const row = event.target.closest('[role=option]');
    if (row) choose(Number(row.id.slice(6)));
  });
  $('list').addEventListener('keydown', event => {
    const last = read.def.brushes.length - 1;
    if (event.key === 'Delete' || event.key === 'Backspace') remove();
    else if (event.key === 'ArrowUp' && event.altKey) move(-1);
    else if (event.key === 'ArrowDown' && event.altKey) move(1);
    else {
      const to = { ArrowUp: Math.max(0, chosen - 1), ArrowDown: Math.min(last, chosen + 1), Home: 0, End: last }[event.key];
      if (to === undefined) return;
      if (to >= 0) choose(to);
    }
    event.preventDefault();
  });

  $('fields').addEventListener('submit', event => event.preventDefault());
  $('fields').addEventListener('input', ({ target }) => {
    const { f, v } = target.dataset;
    const brush = brushNow();
    if (target.tagName === 'INPUT' && target.type !== 'checkbox') typing = target;
    let made = true;
    if (v) made = changeValue(target);
    else if (f === 'blend') {
      let next = W.setProperty(text, chosen, 'blend', target.value);
      // An eraser may have no colour, and any other disc needs one.
      if (brush.kind === 'disc' && !brush.colour && target.value !== 'erase') next = W.setProperty(next, chosen, 'colour', [1, 1, 1]);
      made = edit(null, next);
    }
    else if (f === 'colour-mode') {
      apart = target.value === 'apart' ? chosen : null;
      const [a] = read.def.oscillators;
      const first = brush.colour && brush.colour.find(value => typeof value === 'object');
      const from = first ? first.from : a && a.name;
      if (target.value === 'one') made = edit(null, W.setProperty(text, chosen, 'colour', [1, 1, 1]));
      else if (target.value === 'whole' && from) {
        made = edit(null, W.setProperty(text, chosen, 'colour', CHANNELS.map((_, channel) => ({ from, flip: false, times: 1, plus: 0, ...first, channel }))));
      } else if (target.value === 'whole') say('Add an oscillator first, under Oscillators.');
      else if (!brush.colour) made = edit(null, W.setProperty(text, chosen, 'colour', [1, 1, 1]));
    } else if (f === 'colour') {
      const to = [1, 3, 5].map(at => Math.round((parseInt(target.value.slice(at, at + 2), 16) / 255) * 1000) / 1000);
      made = edit(`${chosen}/colour`, W.setProperty(text, chosen, 'colour', to));
    } else if (f === 'sheet') {
      if (target.value) made = edit(null, W.setProperty(text, chosen, 'sheet', { file: target.value, grid: brush.grid }));
    } else if (f === 'across' || f === 'down') {
      const n = Number(target.value);
      if (!(Number.isInteger(n) && n >= 1 && n <= 64) || !brush.sheet) made = false;
      else {
        const grid = f === 'across' ? [n, brush.grid[1]] : [brush.grid[0], n];
        let next = W.setProperty(text, chosen, 'sheet', { file: brush.sheet, grid });
        // A frame the sheet no longer has becomes its last.
        if (typeof brush.frame === 'number' && brush.frame > grid[0] * grid[1]) next = W.setProperty(next, chosen, 'frame', grid[0] * grid[1]);
        made = edit(`${chosen}/grid/${f}`, next);
      }
    } else if (f === 'stretch') {
      const [width = 0.2] = brush.size || [];
      made = edit(null, W.setProperty(text, chosen, 'size', target.checked ? [width, width] : [width]));
    }
    flag(target, !made);
    draw();
  });
  $('fields').addEventListener('click', ({ target }) => {
    const button = target.closest('[data-frame]');
    if (button) setValue('frame', Number(button.dataset.frame), 'pick');
  });

  // A number that was being typed is tidied when the keyboard leaves it.
  document.addEventListener('focusout', ({ target }) => {
    if (target !== typing) return;
    typing = null;
    target.removeAttribute('aria-invalid');
    draw();
  });

  // ---- The bar, the tabs and the time ---------------------------------------

  $('done').onclick = () => port.postMessage({ type: 'done' });
  $('undo').onclick = undo;
  $('redo').onclick = redo;
  $('play').onclick = () => setPlaying(!playing);
  $('restart').onclick = () => goTo(0);
  $('still').onclick = () => goTo(read.def.still);
  $('time').oninput = () => goTo(Number($('time').value));
  for (const radio of document.querySelectorAll('[name=tab]')) {
    radio.onchange = () => {
      tab = radio.value;
      removing = null;
      draw();
    };
  }

  /** The block of the guide's button: the swatch that comes with the extension if the book has it, and one disc. */
  $('begin').onclick = () => {
    const hrefs = page.images.map(image => image.href);
    const reads = (from, channel = 0, times = 1) => ({ from, channel, flip: false, times, plus: 0 });
    const ours = hrefs.find(href => OURS.file.test(href));
    let next = read.def.swatch ? text : W.setSetting(text, 'swatch', ours ? swatchWords(ours, OURS.rows) : hrefs.find(href => /swatch/i.test(href)) || hrefs[0]);
    const { rows } = parse(next).def;
    [['a', 1, 225, 0.7], ['b', 1, 225, 1.1], ['c', 3, 85, 0.1]].forEach(([name, row, ring, speed]) => {
      const place = rows ? { row: Math.min(row, rows) } : { ring, centre: [256, 256] };
      next = W.addOscillator(next, { name, speed, start: 0, ...place });
    });
    next = W.addBrush(next, 'disc', [['at', [reads('a'), reads('b', 1)]], ['size', reads('a', 2, 0.3)], ['colour', CHANNELS.map((_, channel) => reads('c', channel))], ['opacity', 0.1]]);
    edit(null, next);
    $('play').focus();
  };

  document.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    if (event.key === 'Escape' && removing !== null) {
      removing = null;
      draw();
    } else if ((event.metaKey || event.ctrlKey) && (key === 'z' || key === 'y')) {
      event.preventDefault();
      typing = null;
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    }
  });

  // ---- Messages from the app ------------------------------------------------

  function open(message) {
    document.documentElement.style.colorScheme = message.dark ? 'dark' : 'light';
    for (const name in message.colors) {
      document.documentElement.style.setProperty(`--${name}`, message.colors[name]);
    }
    const parsed = parse(message.text);
    const same = read && message.text === text;
    page = { number: message.page, size: message.size, images: message.images };
    for (const [href, { broken }] of pictures) if (broken) pictures.delete(href);
    const bad = parsed.where.kinds.indexOf('bad');
    if (bad > -1) {
      port.postMessage({ type: 'unreadable', page: page.number, line: bad + 1 });
      return;
    }
    typing = null;
    // The same block sent again, for a new look or new pictures, keeps its undo and its place.
    if (!same) {
      [text, read] = [message.text, parsed];
      [chosen, apart, removing, done, undone, lastKey] = [0, null, null, [], [], null];
      [muted, solo] = [new Set(), new Set()];
      fieldsKey = ringsKey = '';
      // The page in the book starts from its still, so the painting here does too.
      seconds = parsed.def.still;
      setPlaying(!still.matches);
      say('');
    }
    sizePage();
    begin();
    draw();
  }

  port.onmessage = ({ data }) => {
    if (data.type === 'open') open(data);
    else if (data.type === 'image') received(data);
  };
  new ResizeObserver(() => page && fit()).observe($('stage'));
  requestAnimationFrame(frame);
  port.postMessage({ type: 'ready' });
}
