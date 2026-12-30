// Reads a scintillascope block (SYNTAX.md) into a definition, and lists its mistakes.
(function (root) {
  'use strict';
  const NUMBER = '\\d+(?:\\.\\d+)?|\\.\\d+';
  const DRIVEN = new RegExp(
    `^(flip\\s+)?([a-wyz])(?:\\.(red|green|blue))?(?:\\s*[x×]\\s*(${NUMBER}))?(?:\\s*\\+\\s*(${NUMBER}))?$`
  );
  const CHANNELS = ['red', 'green', 'blue'];
  const BLENDS = { normal: 'source-over', lighter: 'lighter', darker: 'darken', multiply: 'multiply', screen: 'screen', erase: 'destination-out' };
  /** How many values each property of a brush takes. */
  const COUNTS = {
    disc: { at: [2], size: [1], colour: [1, 3], opacity: [1] },
    sprite: { at: [2], size: [1, 2], angle: [1], pivot: [2], frame: [1], opacity: [1] },
  };
  const HAS = {
    disc: 'A disc has at, size, colour, opacity and blend.',
    sprite: 'A sprite has sheet, frame, at, size, angle, pivot, opacity and blend.',
  };
  const NEEDS = { disc: ['at', 'size', 'colour'], sprite: ['sheet', 'at', 'size'] };
  const isBrush = words => Object.hasOwn(COUNTS, words);
  const newBrush = kind => ({
    kind,
    at: null,
    size: null,
    opacity: 1,
    blend: BLENDS.normal,
    ...(kind === 'disc' ? { colour: null } : { sheet: null, grid: [1, 1], frame: 1, angle: 0, pivot: [0.5, 0.5] }),
  });
  const seconds = text => (/^\d+(\.\d+)?s$/.test(text) && parseFloat(text)) || null;

  function parse(text) {
    const def = { title: '', swatch: '', rows: 0, background: '#000000', turn: 60, marks: 6, still: 200, autoplay: 'usual', oscillators: [], brushes: [] };
    const problems = [];
    const uses = [];
    const lineOf = new Map();
    // Which line holds what, counted from 0, so that the editor can change one and leave the rest.
    const where = { kinds: [], fences: [], settings: {}, sections: {}, oscillators: [], brushes: [] };
    let line = 0;
    const wrong = (message, at = line) => problems.push({ line: at, message });
    let section = null;
    let brush = null;

    function setting(words) {
      const [, key, value] = /^([a-z]+):\s*(.*)$/.exec(words) || [];
      where.settings[key] = line - 1;
      if (key === 'title') def.title = value;
      else if (key === 'swatch') {
        const [, file, rows] = /^(.*?)(?:\s*,\s*(\d+)\s+rows?)?$/.exec(value);
        if (rows && !Number(rows)) wrong('A swatch has at least 1 row, such as "Images/swatch.png, 24 rows".');
        else Object.assign(def, { swatch: file, rows: Number(rows || 0) });
      }
      else if (key === 'background') {
        if (/^#[0-9a-f]{6}$/i.test(value)) def.background = value;
        else wrong(`The background is a colour such as #000000, not "${value}".`);
      } else if (key === 'marks') {
        const marks = /^\d+(\.\d+)?$/.test(value) ? Number(value) : 0;
        if (!marks || marks > 60) wrong(`"marks" is a number up to 60, such as 6, not "${value}".`);
        else def.marks = marks;
      } else if (key === 'turn' || key === 'still') {
        const time = seconds(value);
        if (!time || time > 600) wrong(`"${key}" is a time up to 600s, such as 60s, not "${value}".`);
        else def[key] = time;
      } else if (key === 'autoplay') {
        if (value === 'usual' || value === 'always') def.autoplay = value;
        else wrong(`"autoplay" is usual or always, not "${value}".`);
      } else wrong(`"${words}" isn't a setting. The settings are title, swatch, background, turn, marks, still and autoplay.`);
    }

    function oscillator(words) {
      const [name, ...rest] = words.split(/\s+/);
      if (!/^[a-wyz]$/.test(name)) return wrong(`An oscillator's name is one lowercase letter other than x, not "${name}".`);
      if (def.oscillators.some(o => o.name === name)) return wrong(`Two oscillators are called ${name}.`);
      const o = { name, speed: null, start: 0 };
      while (rest.length) {
        const key = rest.shift();
        const count = { row: 1, ring: 1, speed: 1, start: 1, centre: 2 }[key];
        if (!count) return wrong(`"${key}" isn't something an oscillator has. It has a row or a ring, a speed, a start, and with a ring a centre.`);
        const numbers = rest.splice(0, count).map(Number);
        if (numbers.length < count || !numbers.every(Number.isFinite)) return wrong(`"${key}" needs ${count === 1 ? 'a number' : 'two numbers'} after it.`);
        o[key] = count === 1 ? numbers[0] : numbers;
      }
      if ((o.row === undefined && o.ring === undefined) || o.speed === null) return wrong(`Oscillator ${name} needs a row or a ring, and a speed.`);
      if (o.row !== undefined) {
        if (o.ring !== undefined || o.centre) return wrong(`Oscillator ${name} reads a row, so it can't have a ${o.centre ? 'centre' : 'ring'}.`);
        if (!Number.isInteger(o.row) || o.row < 1) return wrong(`Rows are counted from 1, so there is no row ${o.row}.`);
      } else o.centre = o.centre || [256, 256];
      if (o.ring < 0) return wrong(`Oscillator ${name}'s ring is a distance, so it can't be below 0.`);
      def.oscillators.push(o);
      where.oscillators.push(line - 1);
    }

    /** One value: a number, or { from, channel, flip, times, plus }. */
    function value(words, colour) {
      if (new RegExp(`^(${NUMBER})$`).test(words)) return Number(words);
      const found = DRIVEN.exec(words);
      if (!found) return null;
      const [, flip, from, channel, times, plus] = found;
      uses.push({ from, line });
      return { from, channel: channel ? CHANNELS.indexOf(channel) : colour ? null : 0, flip: Boolean(flip), times: times ? Number(times) : 1, plus: plus ? Number(plus) : 0 };
    }

    function property(words) {
      const [, word, rest] = /^(\S+)\s*(.*)$/.exec(words);
      const key = word === 'color' ? 'colour' : word;
      where.brushes.at(-1).props[key] = line - 1;
      if (key === 'blend') {
        if (Object.hasOwn(BLENDS, rest)) brush.blend = BLENDS[rest];
        else wrong(`"${rest}" isn't a blend. The blends are ${Object.keys(BLENDS).join(', ')}.`);
        return;
      }
      if (key === 'sheet' && brush.kind === 'sprite') {
        const [, file, across, down] = /^(.*?)(?:\s*,\s*(\d+)\s*[x×]\s*(\d+))?$/.exec(rest);
        const grid = across ? [Number(across), Number(down)] : [1, 1];
        if (!file || !grid[0] || !grid[1]) return wrong('"sheet" needs a picture, and how many frames it holds across and down, such as "Images/birds.png, 6 x 4".');
        return Object.assign(brush, { sheet: file, grid });
      }
      const counts = Object.hasOwn(COUNTS[brush.kind], key) && COUNTS[brush.kind][key];
      if (!counts) return wrong(`"${words}" doesn't belong here. ${HAS[brush.kind]}`);
      const parts = rest.split(',').map(part => part.trim());
      if (!counts.includes(parts.length)) return wrong(`"${word}" needs ${counts.join(' or ')} value${counts.at(-1) > 1 ? 's, with commas between' : ''}.`);
      const values = parts.map(part => value(part, key === 'colour' && parts.length === 1));
      const bad = values.indexOf(null);
      if (bad > -1) return wrong(`"${parts[bad]}" isn't a value. Write a number, or an oscillator such as "a", "a.green x 0.5" or "flip a".`);
      if (key === 'colour' && values.length === 1) {
        // One value stands for all three: an oscillator's own colour, or a grey.
        const [one] = values;
        brush.colour = CHANNELS.map((_, i) => (typeof one === 'object' && one.channel === null ? { ...one, channel: i } : one));
      } else brush[key] = counts.at(-1) > 1 ? values : values[0];
    }

    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    let fence = 0;
    for (const raw of lines) {
      line++;
      const words = raw.replace(/(^|\s)#(\s.*)?$/, '').trim();
      const before = problems.length;
      let kind = 'property';
      if (!words) kind = raw.trim() ? 'comment' : 'blank';
      else if (/^-{3,}$/.test(words) && fence < 2 && !section) {
        fence++;
        kind = 'fence';
        where.fences.push(line - 1);
      } else if (fence === 1) {
        setting(words);
        kind = 'setting';
      } else if (words === 'OSCILLATORS' || words === 'BRUSHES') {
        [section, brush] = [words, null];
        kind = 'section';
        where.sections[words] = line - 1;
      } else if (section === 'OSCILLATORS') {
        oscillator(words);
        kind = 'oscillator';
      } else if (section === 'BRUSHES' && isBrush(words)) {
        brush = newBrush(words);
        def.brushes.push(brush);
        lineOf.set(brush, line);
        where.brushes.push({ line: line - 1, props: {} });
        kind = 'brush';
      } else if (brush) property(words);
      else if (section === 'BRUSHES') wrong(`"${words}" doesn't belong here. A brush begins with "disc" or "sprite".`);
      else wrong(`"${words}" comes before OSCILLATORS or BRUSHES.`);
      // A line with a mistake in it is one the editor can't follow.
      where.kinds.push(problems.length > before ? 'bad' : kind);
    }

    if (fence === 1) {
      wrong('The settings need a line of --- after them.', 1);
      where.kinds[where.fences[0]] = 'bad';
    }
    if (!def.swatch) wrong('The settings need a swatch, such as "swatch: Images/swatch.png".', null);
    if (!def.brushes.length) wrong('There are no brushes, so nothing would be drawn.', null);
    for (const { from, line: at } of uses) if (!def.oscillators.some(o => o.name === from)) wrong(`There is no oscillator ${from}.`, at);
    def.oscillators.forEach(({ name, row }, i) => {
      if (!row || row <= def.rows) return;
      const why = def.rows ? `The swatch has ${def.rows} row${def.rows > 1 ? 's' : ''}` : 'The swatch needs its number of rows, such as "Images/swatch.png, 24 rows"';
      wrong(`${why}, so oscillator ${name} can't read row ${row}.`, where.oscillators[i] + 1);
    });
    for (const b of def.brushes) {
      // An eraser has no colour of its own.
      const missing = NEEDS[b.kind].filter(key => b[key] === null && !(key === 'colour' && b.blend === BLENDS.erase));
      if (missing.length) wrong(`This ${b.kind} needs ${missing.join(' and ')}.`, lineOf.get(b));
      // A plain number names one frame; an oscillator runs over all of them.
      const frames = b.sheet && b.grid[0] * b.grid[1];
      if (frames && typeof b.frame === 'number' && !(Number.isInteger(b.frame) && b.frame >= 1 && b.frame <= frames))
        wrong(`This sprite's sheet has frames 1 to ${frames}, so there is no frame ${b.frame}.`, lineOf.get(b));
    }
    problems.sort((a, b) => (a.line || 0) - (b.line || 0));
    return { def, problems, where };
  }

  root.ScintillascopeParse = { parse, DRIVEN };
})(globalThis);
