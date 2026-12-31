/**
 * Reads and writes the lines of a picklet block (process/PICKLETS_EXTENSION.md).
 *
 * One line is one layer, a picture; the first line is at the back:
 *
 *   face-2 90,-11 turn 7.91 > 86,9 turn 0 pivot 72,131 faded 0.5 "Words"
 *
 * In order: the picture's name; where its top left corner is when the page
 * opens; `>` and where it is at the end of the drag; the point in the picture
 * it turns about, its middle unless given; how opaque it is, 0 to 1; the words
 * in the picture, for readers who can't see it. Only the name and the first
 * place are needed.
 *
 *   arm on torso 12,40 turn 0 > 12,40 turn 90 > 12,40 turn 0 pivot 80,9
 *
 * `on` and the name of another layer attach this one to it, as with a pin: its
 * places are then in that picture, from its top left corner, and it goes where
 * that picture goes. More `>` places are more poses, evenly spaced over the drag.
 * `drag`, before the words, marks the picture the reader drags, from its start to
 * its end. `onward`, in the same place, marks one that goes on by as much with every
 * drag, repeating itself, and never back. A line `frames 12` shows the drag as that
 * many steps.
 *
 * `read` never throws: a line it can't follow comes back with an `error`, and
 * its text as it was, so an editor can leave it alone. `write` gives the text
 * of one layer, and `write(read(line))` is the line again, given single spaces
 * and numbers without padding.
 *
 * `find` gives the pictures a name stands for, and `nameOf` the shortest name
 * for a picture. Both work on addresses such as Images/face-2.png.
 *
 * `posesOf` lists a layer's poses and `poseAt` gives the place between them.
 * `attach` works out what each layer is on, and `transformAt` the CSS transform
 * that puts it in its place.
 *
 * @typedef {{ x: number, y: number, turn?: number }} Place  turn is in degrees, clockwise
 * @typedef {{ image: string, on?: string, start: Place, through?: Place[], end?: Place, pivot?: { x: number, y: number }, faded?: number, onward?: boolean, drag?: boolean, words?: string }} Layer
 * @typedef {{ line: number, text: string, layer?: Layer, frames?: number, error?: string }} Line
 */
// eslint-disable-next-line no-unused-vars
var pickletNotation = (function () {
  var NUMBER = '(-?\\d+(?:\\.\\d+)?)';
  var POINT = new RegExp('^' + NUMBER + ',' + NUMBER + '(?=\\s|$)');
  var ONE = new RegExp('^' + NUMBER + '(?=\\s|$)');

  /** @param {string} text @returns {Layer} */
  function readLayer(text) {
    var rest = text.trim();

    function take(pattern) {
      var found = pattern.exec(rest);
      if (found) rest = rest.slice(found[0].length).trim();
      return found;
    }
    function need(pattern, what) {
      var found = take(pattern);
      if (!found) throw new Error('expected ' + what + (rest ? ', not "' + rest + '"' : ''));
      return found;
    }
    function point(what) {
      var found = need(POINT, what);
      return { x: Number(found[1]), y: Number(found[2]) };
    }
    function place(what) {
      var at = point(what);
      if (take(/^turn(?=\s|$)/)) at.turn = Number(need(ONE, 'degrees after "turn"')[1]);
      return at;
    }

    var layer = { image: need(/^[^\s">,]+(?=\s|$)/, 'the name of a picture')[0] };
    if (take(/^on(?=\s|$)/)) {
      layer.on = need(/^[^\s">,]+(?=\s|$)/, 'the name of a picture after "on"')[0];
    }
    layer.start = place('a place such as 120,40 after the picture');
    var later = [];
    while (take(/^>/)) later.push(place('a place such as 120,40 after ">"'));
    if (later.length > 0) layer.end = later.pop();
    if (later.length > 0) layer.through = later;
    if (take(/^pivot(?=\s|$)/)) layer.pivot = point('a point such as 20,35 after "pivot"');
    if (take(/^faded(?=\s|$)/)) {
      layer.faded = Number(need(ONE, 'a number from 0 to 1 after "faded"')[1]);
      if (layer.faded < 0 || layer.faded > 1) throw new Error('"faded" goes from 0 to 1');
    }
    if (take(/^onward(?=\s|$)/)) layer.onward = true;
    if (take(/^drag(?=\s|$)/)) layer.drag = true;
    var words = take(/^"([^"]*)"/);
    if (words) layer.words = words[1];
    if (rest) throw new Error('"' + rest + '" is not expected here');
    return layer;
  }

  /** @param {string} source @returns {Line[]} */
  function read(source) {
    return source
      .replace(/\r?\n$/, '')
      .split(/\r?\n/)
      .map(function (text, i) {
        var line = { line: i + 1, text: text };
        if (!text.trim()) return line;
        try {
          var frames = /^\s*frames\s+(\S+)\s*$/.exec(text);
          if (frames && !POINT.test(frames[1])) {
            if (!/^[1-9]\d?$/.test(frames[1])) {
              throw new Error('"frames" is a whole number from 1 to 99');
            }
            line.frames = Number(frames[1]);
          } else line.layer = readLayer(text);
        } catch (error) {
          line.error = error.message;
        }
        return line;
      });
  }

  /** At most two decimals: finer than a pixel or a degree can show. */
  function number(value) {
    return String(Math.round(value * 100) / 100 || 0);
  }

  function place(at) {
    return (
      number(at.x) + ',' + number(at.y) + (at.turn === undefined ? '' : ' turn ' + number(at.turn))
    );
  }

  /** @param {Layer} layer @returns {string} */
  function write(layer) {
    var text = layer.image + (layer.on ? ' on ' + layer.on : '') + ' ' + place(layer.start);
    (layer.through || []).concat(layer.end || []).forEach(function (at) {
      text += ' > ' + place(at);
    });
    if (layer.pivot) text += ' pivot ' + number(layer.pivot.x) + ',' + number(layer.pivot.y);
    if (layer.faded !== undefined) text += ' faded ' + number(layer.faded);
    if (layer.onward) text += ' onward';
    if (layer.drag) text += ' drag';
    // A quote mark would end the words early, and a line break the layer.
    if (layer.words !== undefined) {
      text += ' "' + layer.words.replace(/"/g, '”').replace(/\s*\n\s*/g, ' ') + '"';
    }
    return text;
  }

  function decode(href) {
    try {
      return decodeURIComponent(href);
    } catch {
      return href;
    }
  }

  /** What a picture may be called, the longest first. */
  function namesOf(href) {
    var path = decode(href);
    var file = path.split('/').pop();
    return [path, path.replace(/^Images\//, ''), file, file.replace(/\.[^.]*$/, '')];
  }

  /**
   * The pictures called `name`: with no ending, with its ending, or by its whole
   * path. The closest match wins, so a full path settles two files of one name.
   * @param {string} name @param {string[]} hrefs @returns {string[]}
   */
  function find(name, hrefs) {
    for (var i = 0; i < 4; i++) {
      var found = hrefs.filter(function (href) {
        return namesOf(href)[i] === name;
      });
      if (found.length > 0) return found;
    }
    return [];
  }

  /**
   * The shortest name that means this picture and no other, or undefined when
   * its file name has something in it that a line can't hold, such as a space.
   * @param {string} href @param {string[]} hrefs @returns {string | undefined}
   */
  function nameOf(href, hrefs) {
    return namesOf(href)
      .reverse()
      .find(function (name) {
        var found = find(name, hrefs);
        return /^[^\s">,]+$/.test(name) && found.length === 1 && found[0] === href;
      });
  }

  /**
   * The way the reader drags a layer marked `drag`: how far across and down from
   * its start to its end, or why it can't be dragged.
   * @param {Layer} layer @returns {{ x?: number, y?: number, error?: string }}
   */
  function wayOf(layer) {
    if (layer.on !== undefined) return { error: 'a picture that is on another can’t be the one to drag' };
    var way = layer.end && { x: layer.end.x - layer.start.x, y: layer.end.y - layer.start.y };
    if (!way || (way.x === 0 && way.y === 0)) {
      return { error: 'the picture to drag needs a different place after ">"' };
    }
    return way;
  }

  /**
   * How far across or down a layer marked `onward` goes with each whole drag, or why
   * it can't. It repeats itself along that line, so it goes straight and never turns.
   * @param {Layer} layer @returns {{ x?: number, y?: number, error?: string }}
   */
  function onwardOf(layer) {
    if (layer.on !== undefined) return { error: 'a picture that is on another can’t go onward' };
    if (layer.drag) return { error: 'the picture the reader drags can’t go onward' };
    var way = layer.end && { x: layer.end.x - layer.start.x, y: layer.end.y - layer.start.y };
    if (!way || layer.through || (way.x === 0) === (way.y === 0)) {
      return { error: 'to go onward, a picture needs one place after ">", straight across or straight up or down' };
    }
    if (layer.start.turn || layer.end.turn) return { error: 'a picture that goes onward can’t turn' };
    return way;
  }

  /** Every pose of a layer, as [x, y, turn]. A pose without a turn keeps the one before. */
  function posesOf(layer) {
    var turn = 0;
    return [layer.start].concat(layer.through || [], layer.end || []).map(function (at) {
      if (at.turn !== undefined) turn = at.turn;
      return [at.x, at.y, turn];
    });
  }

  /**
   * What each layer hangs from: a chain of { poses, pivot } from the loose picture
   * everything is attached to, down to the layer itself, or why there is none.
   * @param {Line[]} lines @returns {Map<Line, { chain?: object[], error?: string }>}
   */
  function attach(lines) {
    var layers = lines.filter(function (line) {
      return line.layer;
    });
    function follow(line) {
      var chain = [];
      var seen = [];
      for (var at = line; at; ) {
        var layer = at.layer;
        if (seen.includes(at)) throw new Error(layer.image + ' ends up on itself');
        seen.push(at);
        var poses = posesOf(layer);
        var turns = poses.some(function (pose) {
          return pose[2] !== 0;
        });
        // It is many pictures end to end, none of them the one to be on.
        if (at !== line && layer.onward) {
          throw new Error(layer.image + ' goes onward, so nothing can be on it');
        }
        // Only the picture itself knows where its middle is.
        if (at !== line && turns && !layer.pivot) {
          throw new Error(layer.image + ' turns with pictures on it, so it needs a pivot');
        }
        chain.unshift({ poses: poses, pivot: layer.pivot ? [layer.pivot.x, layer.pivot.y] : null });
        if (layer.on === undefined) break;
        var found = layers.filter(function (other) {
          return other.layer.image === layer.on;
        });
        if (found.length !== 1) {
          throw new Error((found.length ? 'more than one' : 'no') + ' layer here is called ' + layer.on);
        }
        at = found[0];
      }
      return chain;
    }
    return new Map(
      layers.map(function (line) {
        try {
          return [line, { chain: follow(line) }];
        } catch (error) {
          return [line, { error: error.message }];
        }
      })
    );
  }

  /** Where evenly spaced poses put a layer when the page is dragged `t` of the way. */
  function poseAt(poses, t) {
    var along = t * (poses.length - 1);
    var i = Math.min(Math.floor(along), Math.max(0, poses.length - 2));
    var from = poses[i];
    var to = poses[i + 1] || from;
    return from.map(function (value, k) {
      return Math.round((value + (to[k] - value) * (along - i)) * 1000) / 1000;
    });
  }

  /**
   * The CSS transform of a layer when the page is dragged `t` of the way, about
   * the picture's top left corner. picklets.js has the same sum.
   */
  function transformAt(chain, t) {
    return chain
      .map(function (link) {
        var at = poseAt(link.poses, t);
        var pin = link.pivot ? link.pivot[0] + 'px,' + link.pivot[1] + 'px' : '50%,50%';
        var back = link.pivot ? -link.pivot[0] + 'px,' + -link.pivot[1] + 'px' : '-50%,-50%';
        var place = 'translate(' + at[0] + 'px,' + at[1] + 'px)';
        // A picture that never turns has no need of a pin, which it may not have.
        var turns = link.poses.some(function (pose) {
          return pose[2] !== 0;
        });
        if (!turns) return place;
        return place + ' translate(' + pin + ') rotate(' + at[2] + 'deg) translate(' + back + ')';
      })
      .join(' ');
  }

  return {
    read: read,
    write: write,
    find: find,
    nameOf: nameOf,
    wayOf: wayOf,
    onwardOf: onwardOf,
    posesOf: posesOf,
    poseAt: poseAt,
    attach: attach,
    transformAt: transformAt,
  };
})();
