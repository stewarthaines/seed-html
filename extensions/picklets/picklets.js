// Lets the reader drag the thumb to move a picklet's layers. The positions are in the
// page and its stylesheet; this only sets --t, from 0 (as opened) to 1 (fully dragged).
// Layers attached to others, or with several poses, carry them in data-chain and are
// placed here. With data-frames, everything but the thumb moves in that many steps.
// Letting go at the end follows the page's hidden link to the next one: a reading system
// turns the page for a link, but loses its place if a script changes the address.
// Apple Books turns the page on a drag unless the touch events are cancelled.
(function () {
  var TRAVEL = 200;

  // Where a layer is when the page is dragged t of the way: transformAt in picklet-notation.js.
  function transformAt(chain, t) {
    return chain.map(function (link) {
      var along = t * (link.poses.length - 1);
      var i = Math.min(Math.floor(along), Math.max(0, link.poses.length - 2));
      var from = link.poses[i];
      var to = link.poses[i + 1] || from;
      var at = from.map(function (value, k) {
        return Math.round((value + (to[k] - value) * (along - i)) * 1000) / 1000;
      });
      var pin = link.pivot ? link.pivot[0] + 'px,' + link.pivot[1] + 'px' : '50%,50%';
      var back = link.pivot ? -link.pivot[0] + 'px,' + -link.pivot[1] + 'px' : '-50%,-50%';
      var place = 'translate(' + at[0] + 'px,' + at[1] + 'px)';
      var turns = link.poses.some(function (pose) {
        return pose[2] !== 0;
      });
      if (!turns) return place;
      return place + ' translate(' + pin + ') rotate(' + at[2] + 'deg) translate(' + back + ')';
    }).join(' ');
  }

  function setUp(picklet) {
    if (picklet.querySelector('.picklet-thumb')) return;
    var t = 0;
    var frames = Number(picklet.getAttribute('data-frames')) || 0;
    var springing = 0;
    var chained = Array.prototype.map.call(picklet.querySelectorAll('img[data-chain]'), function (img) {
      return { img: img, chain: JSON.parse(img.getAttribute('data-chain')) };
    });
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
      var shown = frames ? Math.round(t * frames) / frames : t;
      picklet.style.setProperty('--t', shown);
      if (frames) picklet.style.setProperty('--drag', t);
      chained.forEach(function (layer) {
        layer.img.style.transform = transformAt(layer.chain, shown);
      });
      thumb.setAttribute('aria-valuenow', Math.round(t * 100));
    }

    function start(x) {
      cancelAnimationFrame(springing);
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
      if (frames || chained.length > 0) return springBack();
      picklet.classList.add('letting-go');
      show(0);
    }

    // The way the stylesheet's transition goes back, but through the poses and frames.
    function springBack() {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return show(0);
      var far = t;
      var began = null;
      springing = requestAnimationFrame(function back(now) {
        if (began === null) began = now;
        var left = Math.max(0, 1 - (now - began) / 300);
        show(far * left);
        if (left > 0) springing = requestAnimationFrame(back);
      });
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
      cancelAnimationFrame(springing);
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
