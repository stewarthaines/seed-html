// Carries on a scintillascope's painting from the still on its page.
(function () {
  'use strict';
  // Every page of the book loads this from its head; most have no painting.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();

  function ready(image) {
    return new Promise((resolve, reject) => {
      const check = () => (image.naturalWidth ? resolve() : reject(new Error('not loaded')));
      if (image.complete) return check();
      image.addEventListener('load', check, { once: true });
      image.addEventListener('error', reject, { once: true });
    });
  }

  function run() {
    const page = document.querySelector('.scintillascope');
    if (!page || page.classList.contains('scintillascope-live')) return;
    page.classList.add('scintillascope-live');
    const { Painting, unpack } = globalThis.Scintillascope;
    const { def, rings, step } = JSON.parse(page.querySelector('.scintillascope-data').textContent);
    const sheets = Object.fromEntries([...page.querySelectorAll('[data-sheet]')].map(img => [img.getAttribute('data-sheet'), img]));
    const painting = new Painting(def, Object.fromEntries(Object.entries(rings).map(([name, text]) => [name, unpack(text)])), sheets);
    const still = page.querySelector('img');
    const canvas = document.createElement('canvas');
    canvas.width = still.getAttribute('width');
    canvas.height = still.getAttribute('height');
    canvas.setAttribute('aria-hidden', 'true');
    const context = canvas.getContext('2d');

    const button = document.createElement('button');
    button.type = 'button';
    let playing = false;
    let next = 0;
    let previous = null;
    let owed = 0;
    function set(on) {
      playing = on;
      previous = null;
      button.textContent = on ? 'Pause' : 'Play';
      // Pause and Play within one frame would otherwise leave two loops running.
      cancelAnimationFrame(next);
      if (on) next = requestAnimationFrame(frame);
    }
    function frame(now) {
      // SEED.html's preview puts each new page in the same window.
      if (!playing || !page.isConnected) return;
      if (previous !== null) {
        // After a wait, such as a hidden tab, it carries on instead of catching up.
        owed += (Math.min(100, now - previous) / 1000) * def.marks;
        const steps = Math.floor(owed);
        owed -= steps;
        painting.paint(context, canvas.width, canvas.height, steps);
      }
      previous = now;
      next = requestAnimationFrame(frame);
    }
    // Apple Books takes a tap on a plain button as a page turn, a zoom or its own controls,
    // unless the touch events are cancelled, and then there is no click
    // (process/APPLE_BOOKS_BEHAVIOUR.md). So it acts when a finger, pen or mouse lifts,
    // and on a click only from a keyboard or a screen reader.
    for (const type of ['touchstart', 'touchmove', 'touchend']) {
      button.addEventListener(type, event => event.preventDefault(), { passive: false, capture: true });
    }
    let pressed = null;
    let lifted = -Infinity;
    button.addEventListener('pointerdown', event => {
      if (event.button === 0) pressed = event.pointerId;
    });
    button.addEventListener('pointercancel', () => (pressed = null));
    button.addEventListener('pointerup', event => {
      if (event.pointerId !== pressed) return;
      pressed = null;
      lifted = performance.now();
      // A finger that slid off the button before lifting has changed its mind.
      const box = button.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (inside) set(!playing);
    });
    button.addEventListener('click', () => {
      if (performance.now() - lifted > 500) set(!playing);
    });

    const begin = () => {
      context.drawImage(still, 0, 0, canvas.width, canvas.height);
      painting.step = step;
      still.after(canvas);
      page.append(button);
      set(def.autoplay === 'always' || !matchMedia('(prefers-reduced-motion: reduce)').matches);
    };
    // If a picture can't be loaded, the page stays as the still.
    Promise.all([still, ...Object.values(sheets)].map(ready)).then(begin, () => {});
  }
})();
