// Changes a scintillascope block (SYNTAX.md) for its editor, a line at a time. Every
// line it isn't asked to change stays as it was written: comments, spacing and order.
// Each function takes the block's text, which parse.js must be able to follow, and
// returns the new text.
(function (root) {
  'use strict';
  const { parse, DRIVEN } = root.ScintillascopeParse;
  const CHANNELS = ['red', 'green', 'blue'];
  /** The engine's name for each blend, back to the word the block uses. */
  const BLENDS = { 'source-over': 'normal', lighter: 'lighter', darken: 'darker', multiply: 'multiply', screen: 'screen', 'destination-out': 'erase' };

  const num = n => String(Math.round(n * 10000) / 10000 || 0);
  const read = text => ({ lines: text === '' ? [] : text.split('\n'), ...parse(text) });
  const blank = line => line !== undefined && line.trim() === '';

  /** A line as its indent, its words, and the space and comment after them. */
  function split(raw) {
    const comment = /(^|\s)#(\s.*)?$/.exec(raw);
    const [, indent, words] = /^(\s*)(.*?)\s*$/.exec(comment ? raw.slice(0, comment.index) : raw);
    return { indent, words, tail: raw.slice(indent.length + words.length) };
  }

  /** One value as the block writes it. A colour's only value names its channel, since a bare name there is the whole colour. */
  function value(v, named) {
    if (typeof v === 'number') return num(Math.max(0, v));
    const channel = v.channel || named ? `.${CHANNELS[v.channel]}` : '';
    return (v.flip ? 'flip ' : '') + v.from + channel + (v.times !== 1 ? ` x ${num(v.times)}` : '') + (v.plus ? ` + ${num(v.plus)}` : '');
  }

  /** Red, green and blue, as one value where one says the same. */
  function colour(values) {
    const [red, ...rest] = values;
    if (typeof red === 'number') return rest.every(v => v === red) ? value(red) : values.map(v => value(v)).join(', ');
    const alike = rest.every(v => typeof v === 'object' && v.from === red.from && v.flip === red.flip && v.times === red.times && v.plus === red.plus);
    if (alike && values.every((v, i) => v.channel === i)) return value({ ...red, channel: 0 });
    if (alike && rest.every(v => v.channel === red.channel)) return value(red, true);
    return values.map(v => value(v)).join(', ');
  }

  /** What follows a property's name: a blend's word, a sheet as { file, grid }, or one or more values. */
  function words(key, to) {
    if (key === 'blend') return to;
    if (key === 'sheet') return to.file + (to.grid[0] * to.grid[1] > 1 ? `, ${to.grid[0]} x ${to.grid[1]}` : '');
    if (key === 'colour') return colour(to);
    return [].concat(to).map(v => value(v)).join(', ');
  }

  function setSetting(text, key, to) {
    const { lines, where } = read(text);
    if (Object.hasOwn(where.settings, key)) {
      const at = where.settings[key];
      const { indent, words: old, tail } = split(lines[at]);
      lines[at] = `${indent}${/^[a-z]+:\s*/.exec(old)[0].replace(/:$/, ': ')}${to}${tail}`;
    } else if (where.fences.length === 2) lines.splice(where.fences[1], 0, `${key}: ${to}`);
    else lines.unshift('---', `${key}: ${to}`, '---');
    return lines.join('\n');
  }

  /** An oscillator's line with its numbers changed, and nothing else. A row can become a ring, and a ring a row. */
  function oscillatorLine(raw, o) {
    const { indent, words: old, tail } = split(raw);
    const tokens = old.split(/(\s+)/);
    const gap = tokens[1] || '   ';
    const seen = new Set();
    tokens[0] = o.name;
    const place = tokens.findIndex(word => word === 'row' || word === 'ring');
    tokens[place] = o.row ? 'row' : 'ring';
    const centre = tokens.indexOf('centre');
    // With the space before it, and its two numbers.
    if (o.row && centre > -1) tokens.splice(centre - 1, 6);
    for (let i = 2; i < tokens.length; i += 2) {
      seen.add(tokens[i]);
      for (const n of [].concat(o[tokens[i]])) {
        i += 2;
        // A number that hasn't changed keeps the way it was written.
        if (Number(tokens[i]) !== n) tokens[i] = num(n);
      }
    }
    if (!seen.has('start') && o.start) tokens.push(gap, 'start', ' ', num(o.start));
    if (!o.row && !seen.has('centre') && o.centre.some(n => n !== 256)) tokens.push(gap, 'centre', ' ', num(o.centre[0]), ' ', num(o.centre[1]));
    return indent + tokens.join('') + tail;
  }

  /** Every value that reads an oscillator, rewritten by `change`, which gets the value's words. */
  function changeUses(lines, where, name, change) {
    for (const { props } of where.brushes) {
      for (const [key, at] of Object.entries(props)) {
        if (key === 'blend' || key === 'sheet') continue;
        const { indent, words: old, tail } = split(lines[at]);
        const [, head, rest] = /^(\S+\s*)(.*)$/.exec(old);
        const parts = rest.split(',').map(part => {
          const [, before, core, after] = /^(\s*)(.*?)(\s*)$/.exec(part);
          const found = DRIVEN.exec(core);
          return found && found[2] === name ? before + change(core, found) + after : part;
        });
        lines[at] = indent + head + parts.join(',') + tail;
      }
    }
  }

  /** Change an oscillator. A new name is followed by every brush that reads it. */
  function setOscillator(text, index, o) {
    const { lines, where, def } = read(text);
    const { name } = def.oscillators[index];
    lines[where.oscillators[index]] = oscillatorLine(lines[where.oscillators[index]], o);
    if (o.name !== name) changeUses(lines, where, name, core => core.replace(/^(flip\s+)?./, (all, flip = '') => flip + o.name));
    return lines.join('\n');
  }

  function addOscillator(text, o) {
    const { lines, where } = read(text);
    const last = Math.max(-1, ...where.oscillators);
    const gap = last > -1 ? split(lines[last]).words.split(/(\s+)/)[1] : '   ';
    const line = oscillatorLine(`${o.name}${gap}ring 0${gap}speed 0`, o);
    if (last > -1) lines.splice(last + 1, 0, (/^\s*/.exec(lines[last]))[0] + line);
    else if (Object.hasOwn(where.sections, 'OSCILLATORS')) lines.splice(where.sections.OSCILLATORS + 1, 0, line);
    else {
      // A new section goes before the brushes, or after the settings.
      const brushes = where.sections.BRUSHES;
      const at = brushes !== undefined ? brushes : where.fences.length === 2 ? where.fences[1] + 1 : 0;
      lines.splice(at, 0, 'OSCILLATORS', line, ...(at < lines.length && !blank(lines[at]) ? [''] : []));
    }
    return lines.join('\n');
  }

  /**
   * Take an oscillator out. What read it reads `instead`, another oscillator's
   * name, or without one becomes the number in the middle of its range.
   */
  function removeOscillator(text, index, instead) {
    const { lines, where, def } = read(text);
    changeUses(lines, where, def.oscillators[index].name, (core, found) =>
      instead ? core.replace(/^(flip\s+)?./, (all, flip = '') => flip + instead) : num(Number(found[4] || 1) / 2 + Number(found[5] || 0))
    );
    lines.splice(where.oscillators[index], 1);
    return lines.join('\n');
  }

  /** Set one property of a brush: see `words` for what `to` is. A new line sits like the brush's others. */
  function setProperty(text, index, key, to) {
    const { lines, where } = read(text);
    const { line, props } = where.brushes[index];
    if (Object.hasOwn(props, key)) {
      const { indent, words: old, tail } = split(lines[props[key]]);
      lines[props[key]] = `${indent}${/^\S+\s*/.exec(old)[0].replace(/\S$/, '$& ')}${words(key, to)}${tail}`;
    } else {
      const others = Object.values(props);
      const [, indent, head] = /^(\s*)(\S+\s*)/.exec(others.length ? lines[others[0]] : '  at       ');
      lines.splice(Math.max(line, ...others) + 1, 0, indent + `${key} `.padEnd(head.length) + words(key, to));
    }
    return lines.join('\n');
  }

  /** A brush's first and last lines. Comments straight above it are its own. */
  function extent(where, index) {
    const { line, props } = where.brushes[index];
    let from = line;
    while (where.kinds[from - 1] === 'comment') from--;
    return [from, Math.max(line, ...Object.values(props))];
  }
  /** Whether the block's brushes are written without blank lines between them. */
  const packed = where => where.brushes.length > 1 && where.kinds[extent(where, 1)[0] - 1] !== 'blank';

  /** Add a brush after the others: `kind` is disc or sprite, `props` pairs of a property and its value. */
  function addBrush(text, kind, props) {
    const { lines, where } = read(text);
    const made = [kind, ...props.map(([key, to]) => `  ${`${key} `.padEnd(9)}${words(key, to)}`)];
    if (where.brushes.length) {
      lines.splice(extent(where, where.brushes.length - 1)[1] + 1, 0, ...(packed(where) ? [] : ['']), ...made);
    } else if (Object.hasOwn(where.sections, 'BRUSHES')) lines.splice(where.sections.BRUSHES + 1, 0, ...made);
    else {
      let end = lines.length;
      while (end > 0 && blank(lines[end - 1])) end--;
      lines.splice(end, 0, ...(end ? [''] : []), 'BRUSHES', ...made);
    }
    return lines.join('\n');
  }

  function duplicateBrush(text, index) {
    const { lines, where } = read(text);
    const [from, to] = extent(where, index);
    const gap = packed(where) || (where.brushes.length === 1 && lines[to + 1] !== undefined && !blank(lines[to + 1])) ? [] : [''];
    lines.splice(to + 1, 0, ...gap, ...lines.slice(from, to + 1));
    return lines.join('\n');
  }

  function removeBrush(text, index) {
    const { lines, where } = read(text);
    const [from, to] = extent(where, index);
    lines.splice(from, to - from + 1);
    // One blank line goes with it, so the gaps between the others stay as they were:
    // the one after it, or the one before the last brush.
    const gap = index < where.brushes.length - 1 ? from : from - 1;
    if (blank(lines[gap])) lines.splice(gap, 1);
    return lines.join('\n');
  }

  /** Swap a brush with the one before it (`by` -1) or after it (1). What lies between them stays between them. */
  function moveBrush(text, index, by) {
    const { lines, where } = read(text);
    const [first, second] = [Math.min(index, index + by), Math.max(index, index + by)];
    if (first < 0 || second >= where.brushes.length) return text;
    const [a, b] = [extent(where, first), extent(where, second)];
    return [...lines.slice(0, a[0]), ...lines.slice(b[0], b[1] + 1), ...lines.slice(a[1] + 1, b[0]), ...lines.slice(a[0], a[1] + 1), ...lines.slice(b[1] + 1)].join('\n');
  }

  root.ScintillascopeWrite = { BLENDS, num, setSetting, setOscillator, addOscillator, removeOscillator, setProperty, addBrush, duplicateBrush, removeBrush, moveBrush };
})(globalThis);
