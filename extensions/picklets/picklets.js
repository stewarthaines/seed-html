// Lets the reader drag the thumb to move a picklet's layers. The positions are in the
// page and its stylesheet; this only sets --t, from 0 (as opened) to 1 (fully dragged).
// Letting go at the end follows the page's hidden link to the next one: a reading system
// turns the page for a link, but loses its place if a script changes the address.
// Apple Books turns the page on a drag unless the touch events are cancelled.
(function () {
  var TRAVEL = 200;

  function setUp(picklet) {
    if (picklet.querySelector('.picklet-thumb')) return;
    var t = 0;
    var from = null; // where a drag began, less how far the thumb had already gone

    var thumb = document.createElement('div');
    thumb.className = 'picklet-thumb';
    thumb.tabIndex = 0;
    thumb.setAttribute('role', 'slider');
    thumb.setAttribute('aria-label', 'Slide to read');
    thumb.setAttribute('aria-valuemin', '0');
    thumb.setAttribute('aria-valuemax', '100');

    function show(value) {
      t = Math.min(1, Math.max(0, value));
      picklet.style.setProperty('--t', t);
      thumb.setAttribute('aria-valuenow', Math.round(t * 100));
    }

    function start(x) {
      picklet.classList.remove('letting-go');
      from = x + t * TRAVEL;
    }

    function move(x) {
      if (from !== null) show((from - x) / TRAVEL);
    }

    function letGo() {
      if (from === null) return;
      from = null;
      if (t === 1) {
        var next = picklet.querySelector('a.picklet-next');
        if (next) next.click();
        return;
      }
      picklet.classList.add('letting-go');
      show(0);
    }

    function onTouch(act) {
      return function (event) {
        event.preventDefault();
        act(event);
      };
    }
    var options = { passive: false, capture: true };
    thumb.addEventListener('touchstart', onTouch(function (event) {
      if (from === null) start(event.targetTouches[0].pageX);
    }), options);
    thumb.addEventListener('touchmove', onTouch(function (event) {
      move(event.targetTouches[0].pageX);
    }), options);
    thumb.addEventListener('touchend', onTouch(function (event) {
      if (event.targetTouches.length === 0) letGo();
    }), options);
    thumb.addEventListener('touchcancel', letGo);

    thumb.addEventListener('mousedown', function (event) {
      if (event.button !== 0) return;
      event.preventDefault();
      thumb.focus({ preventScroll: true });
      start(event.pageX);
      function drag(moved) {
        move(moved.pageX);
      }
      function drop() {
        window.removeEventListener('mousemove', drag);
        window.removeEventListener('mouseup', drop);
        letGo();
      }
      window.addEventListener('mousemove', drag);
      window.addEventListener('mouseup', drop);
    });

    // The thumb goes from right to left, so the left arrow moves it on.
    var keys = { ArrowLeft: 0.1, ArrowUp: 0.1, ArrowRight: -0.1, ArrowDown: -0.1, Home: -1, End: 1 };
    thumb.addEventListener('keydown', function (event) {
      if (!keys[event.key]) return;
      event.preventDefault();
      event.stopPropagation();
      picklet.classList.remove('letting-go');
      show(Math.round((t + keys[event.key]) * 10) / 10);
    });

    show(0);
    picklet.appendChild(thumb);
  }

  function setUpAll() {
    Array.prototype.forEach.call(document.querySelectorAll('.picklet'), setUp);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setUpAll);
  else setUpAll();
})();
