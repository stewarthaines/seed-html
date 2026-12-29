// Runs the game on a page: draws, listens, sounds, and keeps the best score.
// Knows nothing about any one game; that is in the page's own data.
(function () {
  'use strict';
  // Every page of the book loads this from its head; most have no game.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();

  function run() {
    const page = document.querySelector('.lcd-game');
    if (!page || page.classList.contains('lcd-live')) return;
    const data = JSON.parse(page.querySelector('.lcd-data').textContent);
    const game = new globalThis.LcdGame.Game(data.def, data);
    const svg = page.querySelector('svg');
    const shapes = [...svg.querySelectorAll('[data-seg]')];
    const status = page.querySelector('[role=status]');
    const part = name => svg.querySelector(`[data-part=${name}]`);
    /** Drawing apps wrap words in a tspan, which holds their position. */
    const words = el => (el && [el, ...el.querySelectorAll('text, tspan')].filter(e => /^(text|tspan)$/.test(e.localName)).pop()) || null;
    const shownStatus = words(part('status'));
    const shownBest = words(part('best'));

    // SVG can't tilt a group in depth, so the direction pad moves to a layer of its own.
    const rocker = part('rocker');
    let pad = null;
    if (rocker) {
      pad = svg.cloneNode(false);
      pad.setAttribute('class', 'lcd-rocker');
      pad.removeAttribute('id');
      pad.removeAttribute('role');
      pad.removeAttribute('aria-label');
      pad.setAttribute('aria-hidden', 'true');
      pad.append(rocker);
      svg.after(pad);
    }

    // --- Best score: one database for each book --------------------------------
    let opening;
    function keep(score) {
      opening = opening || new Promise((resolve, reject) => {
        const request = indexedDB.open(`lcd ${data.book}`, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('best');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return opening.then(db => new Promise((resolve, reject) => {
        const tx = db.transaction('best', 'readwrite');
        const store = tx.objectStore('best');
        const get = store.get(data.game);
        let best;
        get.onsuccess = () => store.put((best = Math.max(get.result || 0, score)), data.game);
        tx.oncomplete = () => resolve(best);
        tx.onerror = tx.onabort = () => reject(tx.error);
      })).then(best => {
        page.dataset.best = best;
        if (shownBest) shownBest.textContent = shownBest.textContent.replace(/\d+/, best);
      }, error => console.warn('Best score not kept:', error));
    }

    // --- Sound -----------------------------------------------------------------
    const NOTES = {
      move: [[880, 0.03]],
      jump: [[1320, 0.05]],
      done: [[660, 0.08], [780, 0.08], [920, 0.08], [1100, 0.12]],
      miss: [[220, 0.15], [180, 0.15], [140, 0.3]],
      start: [[660, 0.08], [990, 0.12]],
      win: [[660, 0.12], [830, 0.12], [990, 0.12], [1320, 0.12], [990, 0.12], [1320, 0.4]],
      warn: [[196, 0.25], [165, 0.4]],
      score: [[1320, 0.05], [1760, 0.09]],
      over: [[330, 0.2], [260, 0.2], [200, 0.5]],
    };
    let audio = null;
    let soundOn = true;
    /** Must run inside a press: reading apps only allow sound after one. */
    function unlockAudio() {
      if (!audio) {
        const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Context) return;
        audio = new Context();
      }
      if (audio.state !== 'running') audio.resume();
    }
    function play(name) {
      if (!soundOn || !audio || audio.state !== 'running') return;
      const tick = /^tick(\d+)$/.exec(name);
      let at = audio.currentTime;
      // Each row that moves has its own pitch, higher for later rows.
      for (const [frequency, seconds] of tick ? [[300 * 1.34 ** tick[1], 0.02]] : NOTES[name]) {
        const tone = audio.createOscillator();
        const gain = audio.createGain();
        tone.type = 'square';
        tone.frequency.value = frequency;
        gain.gain.value = tick ? 0.02 : 0.05;
        tone.connect(gain).connect(audio.destination);
        tone.start(at);
        tone.stop(at + seconds * 0.85);
        at += seconds;
      }
    }

    // --- Drawing and running ---------------------------------------------------
    function draw() {
      const on = game.segments();
      for (const shape of shapes) shape.classList.toggle('on', on.has(shape.dataset.seg));
      if (status.textContent !== game.message) {
        status.textContent = game.message;
        if (shownStatus) shownStatus.textContent = game.message;
      }
    }
    let previous = null;
    function frame(now) {
      // SEED.html's preview puts each new page in the same window.
      if (!page.isConnected) {
        if (audio) audio.close();
        return;
      }
      if (previous !== null) {
        const before = game.state;
        game.update(Math.min(100, now - previous));
        game.takeSounds().forEach(play);
        if (game.state === 'over' && before !== 'over') keep(game.score);
        draw();
      }
      previous = now;
      if (game.state === 'over') previous = null;
      else requestAnimationFrame(frame);
    }
    function press(action) {
      unlockAudio();
      if (action === 'sound') return switchSound();
      const idle = game.state === 'ready' || game.state === 'over';
      game.press(action);
      game.takeSounds().forEach(play);
      if (idle && game.state === 'play') requestAnimationFrame(frame);
      if (game.state !== 'ready') draw();
    }

    // --- Controls --------------------------------------------------------------
    // Real buttons lie over the drawn ones for the keyboard and screen readers.
    // Fingers go to whichever drawn button is nearest, so small ones are easy to hit.
    const REACH = 0.105; // of the page's width
    const LABELS = { left: 'Left', right: 'Right', up: 'Up', down: 'Down', jump: 'Jump', start: 'Start', sound: 'Sound', 'sound on': 'Sound on', 'sound off': 'Sound off', ...data.def.labels };
    const deck = document.createElement('div');
    deck.className = 'lcd-deck';
    const keys = [...page.querySelectorAll('[data-button]')].map(shape => {
      const action = shape.dataset.button;
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', LABELS[action]);
      if (action === 'sound') button.setAttribute('aria-pressed', 'true');
      // Fingers and mice are handled by the deck; a click here is from a keyboard
      // or assistive technology.
      button.addEventListener('click', () => press(action));
      deck.append(button);
      return { action, shape, button };
    });
    page.append(deck);
    const text = words(page.querySelector('[data-button="sound"]'));
    if (text) text.textContent = LABELS['sound on'];
    function switchSound() {
      soundOn = !soundOn;
      keys.find(k => k.action === 'sound').button.setAttribute('aria-pressed', String(soundOn));
      if (text) text.textContent = LABELS[soundOn ? 'sound on' : 'sound off'];
    }
    function layOut() {
      const from = page.getBoundingClientRect();
      if (!from.width || !keys.length) return;
      if (pad) {
        // It tilts about its own middle, as deep as it is big.
        const b = rocker.getBoundingClientRect();
        const share = (at, start, size) => `${(100 * (at - start)) / size}%`;
        pad.style.transformOrigin = `${share(b.left + b.width / 2, from.left, from.width)} ${share(b.top + b.height / 2, from.top, from.height)}`;
        pad.style.setProperty('--lcd-depth', `${from.width * 0.63}px`);
      }
      for (const key of keys) {
        const b = key.shape.getBoundingClientRect();
        key.box = { left: b.left - from.left, top: b.top - from.top, right: b.right - from.left, bottom: b.bottom - from.top };
        Object.assign(key.button.style, { left: `${key.box.left}px`, top: `${key.box.top}px`, width: `${b.width}px`, height: `${b.height}px` });
      }
      const top = Math.min(...keys.map(k => k.box.top)) - from.width * 0.03;
      Object.assign(deck.style, { top: `${top}px`, height: `${from.height - top}px` });
      for (const { button, box } of keys) button.style.top = `${box.top - top}px`;
    }
    // A page loaded ahead of time can be measured too early.
    for (const type of ['pageshow', 'resize']) addEventListener(type, layOut);
    layOut();

    const nearest = e => {
      const from = page.getBoundingClientRect();
      const x = e.clientX - from.left;
      const y = e.clientY - from.top;
      let best = null;
      for (const key of keys) {
        const { left, top, right, bottom } = key.box;
        const away = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
        if (away <= REACH * from.width && (!best || away < best.away)) best = { key, away };
      }
      return best && best.key;
    };
    const held = new Map();
    deck.addEventListener('pointerdown', e => {
      // Not while the pad is tilted: its arrows are out of place.
      if (!held.size) layOut();
      const key = nearest(e);
      if (!key) return;
      held.set(e.pointerId, key);
      key.shape.classList.add('down');
      if (pad) pad.dataset.tilt = key.action;
      press(key.action);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'])
      deck.addEventListener(type, e => {
        const key = held.get(e.pointerId);
        if (key) key.shape.classList.remove('down');
        if (pad && key && pad.dataset.tilt === key.action) delete pad.dataset.tilt;
        held.delete(e.pointerId);
        if (type === 'pointerup') unlockAudio();
      });

    // Cancelling touch events is what stops Apple Books turning the page or zooming
    // (process/APPLE_BOOKS_BEHAVIOUR.md). Elsewhere only a double tap is taken.
    const TOUCHES = ['touchstart', 'touchmove', 'touchend'];
    const CANCELLING = { passive: false, capture: true };
    let lastEnd = -Infinity;
    let second = false;
    for (const type of TOUCHES) {
      deck.addEventListener(type, e => e.preventDefault(), CANCELLING);
      page.addEventListener(type, e => {
        if (type === 'touchstart') second = e.timeStamp - lastEnd < 450;
        if (type === 'touchend') lastEnd = e.timeStamp;
        if (second) e.preventDefault();
      }, CANCELLING);
    }
    const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'jump' };
    addEventListener('keydown', e => {
      const action = KEYS[e.key];
      // Space on a focused button is that button's own press.
      if (!action || !page.isConnected || e.repeat || (e.key === ' ' && e.target.closest && e.target.closest('button'))) return;
      // Until a game begins, the arrows are the reading app's, to turn the page.
      if (game.state === 'ready' && action !== 'jump') return;
      e.preventDefault();
      press(action);
    });
    keep(0);
    page.classList.add('lcd-live');
  }
})();
