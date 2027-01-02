// Lets the reader drag the thumb to move a picklet's layers. The positions are in the
// page and its stylesheet; this only sets --t, from 0 (as opened) to 1 (fully dragged).
// Layers attached to others, or with several poses, carry them in data-chain and are
// placed here. With data-frames, everything but the thumb moves in that many steps.
// The picture with data-way is the one to drag, that far across and down
// from its place, which follows; without one,
// it is the bottom right corner, 200px to the left.
// Letting go at the end follows the page's hidden link to the next one: a reading system
// turns the page for a link, but loses its place if a script changes the address.
// Pictures with data-onward go on by that much with every drag forward and never back, and
// drift a little after a quick one. A page with one is for dragging again and again, so it
// springs back from the end too, and the reader turns the page the usual way.
// Apple Books turns the page on a drag unless the touch events are cancelled.
(function () {
  var FINGER = 44; // the least there is to take hold of, in px
  var DRIFT = 200; // how long a drift takes to slow to about a third, in ms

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

  // A picture has no size until it has loaded, nor while the page is hidden, which is how
  // READ.html loads one.
  function whenSized(img, fit) {
    fit();
    img.addEventListener('load', fit);
    if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(img);
  }

  // A picture that goes onward, repeated end to end over the page: one box, moved by up to one
  // picture's length and back again, where it looks the same. The picture itself stays, unseen,
  // for its words.
  function onwardStrip(img, picklet) {
    var numbers = img.getAttribute('data-onward').split(',').map(Number);
    var across = numbers[0] !== 0;
    var perDrag = across ? numbers[0] : numbers[1];
    var opening = across ? numbers[2] : numbers[3];
    var strip = document.createElement('div');
    strip.className = 'picklet-onward';
    strip.style.opacity = img.style.opacity;
    var length = 0;
    var gone = 0;

    function put(drags) {
      gone = drags;
      if (!length) return;
      var along = (opening + perDrag * drags) % length;
      if (along > 0) along -= length;
      strip.style.transform = across
        ? 'translate(' + along + 'px,' + numbers[3] + 'px)'
        : 'translate(' + numbers[2] + 'px,' + along + 'px)';
    }
    function fit() {
      var wide = img.offsetWidth;
      var high = img.offsetHeight;
      if (!wide || !high) return;
      length = across ? wide : high;
      strip.style.width = (across ? parseFloat(picklet.style.width) + wide : wide) + 'px';
      strip.style.height = (across ? high : parseFloat(picklet.style.height) + high) + 'px';
      strip.style.backgroundSize = wide + 'px ' + high + 'px';
      strip.style.backgroundImage = 'url("' + img.src + '")';
      img.style.opacity = 0;
      put(gone);
    }
    img.parentNode.insertBefore(strip, img);
    whenSized(img, fit);
    return put;
  }

  function setUp(picklet) {
    if (picklet.querySelector('.picklet-thumb')) return;
    var t = 0;
    var frames = Number(picklet.getAttribute('data-frames')) || 0;
    var springing = 0;
    var chained = Array.prototype.map.call(picklet.querySelectorAll('img[data-chain]'), function (img) {
      return { img: img, chain: JSON.parse(img.getAttribute('data-chain')) };
    });
    var strips = Array.prototype.map.call(picklet.querySelectorAll('img[data-onward]'), function (img) {
      return onwardStrip(img, picklet);
    });
    var gone = 0; // how many drags forward the reader has made, for the strips
    var reached = 0; // how far along the page was last drawn
    var drifting = 0;
    var lately = []; // the last moments of a drag: { at, along }
    var from = null; // where a drag began: { x, y, t }
    var held = picklet.querySelector('img[data-way]');
    var way = held ? held.getAttribute('data-way').split(',').map(Number) : [-200, 0];

    var thumb = document.createElement('div');
    thumb.className = 'picklet-thumb';
    thumb.tabIndex = 0;
    thumb.setAttribute('role', 'slider');
    thumb.setAttribute('aria-label', 'Slide to read');
    thumb.setAttribute('aria-valuemin', '0');
    thumb.setAttribute('aria-valuemax', '100');

    // Over the picture to drag, wherever it is and however big.
    function fit() {
      var wide = Math.max(FINGER, held.offsetWidth);
      var high = Math.max(FINGER, held.offsetHeight);
      thumb.style.left = way[2] - (wide - held.offsetWidth) / 2 + 'px';
      thumb.style.top = way[3] - (high - held.offsetHeight) / 2 + 'px';
      thumb.style.right = thumb.style.bottom = 'auto';
      thumb.style.width = wide + 'px';
      thumb.style.height = high + 'px';
    }
    if (held) {
      picklet.style.setProperty('--way-x', way[0]);
      picklet.style.setProperty('--way-y', way[1]);
      whenSized(held, fit);
    }

    function show(value) {
      t = Math.min(1, Math.max(0, value));
      var shown = frames ? Math.round(t * frames) / frames : t;
      picklet.style.setProperty('--t', shown);
      if (frames) picklet.style.setProperty('--drag', t);
      chained.forEach(function (layer) {
        layer.img.style.transform = transformAt(layer.chain, layer.img === held ? t : shown);
      });
      // It stays under the finger while the rest goes in steps.
      if (held) held.style.setProperty('--t', t);
      thumb.setAttribute('aria-valuenow', Math.round(t * 100));
      if (shown > reached) {
        cancelAnimationFrame(drifting);
        drifting = 0;
        goOn(shown - reached);
      }
      reached = shown;
    }

    function goOn(by) {
      gone += by;
      strips.forEach(function (put) {
        put(gone);
      });
    }

    // Carry on at the speed of the drag, slowing to a stop. It begins when the reader lets go,
    // or runs into the end: most hold on there for a moment.
    function drift() {
      if (drifting || strips.length === 0 || frames) return;
      var last = lately[lately.length - 1];
      var first = lately.find(function (moment) {
        return last.at - moment.at < 80;
      });
      if (!last || performance.now() - last.at > 100 || last.at === first.at) return;
      var speed = Math.min(1 / DRIFT, (last.along - first.along) / (last.at - first.at)); // drags a ms, to drift one at most
      if (speed < 0.0005 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var before = last.at;
      drifting = requestAnimationFrame(function on(now) {
        var slower = speed * Math.exp(-Math.max(0, now - before) / DRIFT);
        goOn((speed - slower) * DRIFT);
        speed = slower;
        before = Math.max(before, now);
        drifting = speed > 0.00005 ? requestAnimationFrame(on) : 0;
      });
    }

    function start(at) {
      cancelAnimationFrame(springing);
      picklet.classList.remove('letting-go');
      from = { x: at.pageX, y: at.pageY, t: t };
      lately = [];
    }

    function move(at) {
      if (from === null) return;
      // How far along the way, whichever way it goes.
      var along = (at.pageX - from.x) * way[0] + (at.pageY - from.y) * way[1];
      along /= way[0] * way[0] + way[1] * way[1];
      lately = lately.slice(-9).concat({ at: performance.now(), along: along });
      var before = t;
      show(from.t + along);
      if (before < 1 && t === 1) drift();
    }

    function letGo() {
      if (from === null) return;
      from = null;
      drift();
      if (t === 1 && strips.length === 0) {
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
      if (from === null) start(event.targetTouches[0]);
    }), options);
    thumb.addEventListener('touchmove', onTouch(function (event) {
      move(event.targetTouches[0]);
    }), options);
    thumb.addEventListener('touchend', onTouch(function (event) {
      if (event.targetTouches.length === 0) letGo();
    }), options);
    thumb.addEventListener('touchcancel', letGo);

    thumb.addEventListener('mousedown', function (event) {
      if (event.button !== 0) return;
      event.preventDefault();
      thumb.focus({ preventScroll: true });
      start(event);
      function drag(moved) {
        move(moved);
      }
      function drop() {
        window.removeEventListener('mousemove', drag);
        window.removeEventListener('mouseup', drop);
        letGo();
      }
      window.addEventListener('mousemove', drag);
      window.addEventListener('mouseup', drop);
    });

    // The arrow that points the way it goes moves it on.
    var left = way[0] > 0 ? -0.1 : 0.1;
    var up = way[1] > 0 ? -0.1 : 0.1;
    if (way[0] === 0) left = -0.1;
    var keys = { ArrowLeft: left, ArrowRight: -left, ArrowUp: up, ArrowDown: -up, Home: -1, End: 1 };
    thumb.addEventListener('keydown', function (event) {
      if (!keys[event.key]) return;
      event.preventDefault();
      event.stopPropagation();
      cancelAnimationFrame(springing);
      picklet.classList.remove('letting-go');
      // Another drag, for a reader without a finger to lift.
      if (strips.length > 0 && t === 1 && keys[event.key] > 0) return springBack();
      show(Math.round((t + keys[event.key]) * 10) / 10);
    });

    show(0);
    picklet.appendChild(thumb);
    // The picture to drag appears now that it can be: picklets.css.
    picklet.classList.add('picklet-ready');
  }

  function setUpAll() {
    Array.prototype.forEach.call(document.querySelectorAll('.picklet'), setUp);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setUpAll);
  else setUpAll();
})();
