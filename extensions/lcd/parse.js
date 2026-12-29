// Reads the text of an `lcd` block into a plain object for engine.js. No DOM.
// The notation is described in SYNTAX.md.
(function (root) {
  'use strict';
  const PLACE = /^[a-z]\d+$/;
  const RUN = /^([a-z])(\d+)-([a-z])(\d+)$/;
  const THING = /^[a-z][a-z]+$/;
  const LONGEST = 40; // places in one run
  const EVENTS = [
    'robot passes worker', 'robot passes worker jumping', 'drip meets worker', 'jumper misses crew at a3 or a5',
    'apple ends', 'worker reaches d0', 'worker reaches a1 or a5', 'worker reaches row d', 'worker reaches a0 with plate',
    'worker reaches a5 without plate', 'cell is full', 'every 10 points',
  ];
  const ACTIONS = [
    'score 1', 'miss', 'say "Mind out!"', 'show splat for 900ms', 'show splat here for 900ms', 'show city in turn for 2s',
    'show splat for 900ms hiding worker and sun', 'add cell', 'clear cell', 'clear movers', 'restart sun', 'next round',
    'go to start', 'go to a3', 'stay', 'turn back',
  ];
  // What the controls are called when read aloud, and what the sound button shows.
  const LABELS = ['left', 'right', 'up', 'down', 'jump', 'start', 'sound', 'sound on', 'sound off'];
  const SECTIONS = ['PLAYER', 'MOVERS', 'COUNTERS', 'CLOCK', 'RULES', 'OPENING'];

  class Fault extends Error {}
  const fail = message => { throw new Fault(message); };

  const number = (text, what) => /^\d+(\.\d+)?$/.test(text) ? Number(text) : fail(`"${text}" is not ${what}.`);
  /** `800ms` or `2.8s`, in milliseconds. */
  function time(text) {
    const m = /^(\d+(?:\.\d+)?)(ms|s)$/.exec(text || '');
    return m ? Math.round(m[1] * (m[2] === 's' ? 1000 : 1)) : fail(`"${text || ''}" is not a time such as 800ms or 2.8s.`);
  }
  const thing = text => THING.test(text || '') ? text : fail(`"${text || ''}" is not a name: use two or more lowercase letters.`);
  const listed = text => text.split(/\s*,\s*/).filter(Boolean);
  /** Drops a comment, but not a # inside a message. */
  const uncommented = text => (/^(?:[^"#]|"[^"]*"|\S#)*/.exec(text)[0]).trim();

  /** `a7 l1 b7` or `a0-a7`: places in travelling order. */
  function path(text) {
    const places = [];
    for (const word of text.trim().split(/\s+/)) {
      const run = RUN.exec(word);
      if (run) {
        const [, row, from, end, to] = run;
        if (row !== end) fail(`"${word}" joins two rows. A run stays in one row.`);
        if (Math.abs(to - from) >= LONGEST) fail(`"${word}" is ${Math.abs(to - from) + 1} places long. The most in one run is ${LONGEST}.`);
        const step = Number(to) < Number(from) ? -1 : 1;
        for (let n = Number(from); n !== Number(to) + step; n += step) places.push(row + n);
      } else if (PLACE.test(word)) places.push(word);
      else fail(`"${word}" is not a place. A place is one letter and a number, such as a3.`);
    }
    if (places.length < 2) fail(`"${text.trim()}" needs at least two places.`);
    return places;
  }

  /** `800ms, 25 less each cell, never under 280`; numbers are in the first one's unit. */
  function easing(text) {
    const [first, ...rest] = listed(text);
    const out = { ms: time(first), less: [], min: 0 };
    const unit = /ms$/.test(first) ? 1 : 1000;
    for (const part of rest) {
      let m;
      if ((m = /^(\d+) less each ([a-z]+)$/.exec(part))) out.less.push({ by: m[1] * unit, each: m[2] });
      else if ((m = /^never under (\d+)(ms|s)?$/.exec(part))) out.min = m[2] ? time(m[1] + m[2]) : m[1] * unit;
      else fail(`Can't read "${part}". Expected "25 less each round" or "never under 280".`);
    }
    return out;
  }

  function header(def, line) {
    const m = /^([a-z]+(?: [a-z]+)?):\s*(.+)$/.exec(line);
    if (!m) fail(`Can't read "${line}". A setting is written "title: Peak Load".`);
    const value = m[2].replace(/^(["'])(.*)\1$/, '$2');
    if (['title', 'picture', 'ready', 'over'].includes(m[1])) def[m[1]] = value;
    else if (LABELS.includes(m[1])) def.labels[m[1]] = value;
    else if (m[1] === 'misses') def.misses = number(value, 'a number of misses');
    else if (m[1] === 'pace') def.pace = easing(value);
    else fail(`There is no setting called "${m[1]}".`);
  }

  function player(def, line) {
    const [word, ...rest] = line.split(/\s+/);
    const text = rest.join(' ');
    const p = def.player;
    let m;
    if (word === 'walk' || word === 'climb') p[word].push(...listed(text).map(path));
    else if (word === 'jump' && !text) p.jump = true;
    else if (word === 'start' && PLACE.test(text)) p.start = text;
    else if (word === 'restart' && (m = /^([a-z]\d+) after a miss on ([a-z](?: or [a-z])*)$/.exec(text)))
      p.restart.push({ place: m[1], rows: m[2].split(' or ') });
    else if (word === 'covers')
      for (const part of listed(text)) {
        if (!(m = /^([a-z]\d+):\s*([a-z]\d+(?: [a-z]\d+)*)$/.exec(part))) fail(`Can't read "${part}". Expected "h1: l1 r3".`);
        p.covers[m[1]] = m[2].split(' ');
      }
    else fail(`Can't read "${line}" under PLAYER. Expected a line such as "walk a0-a7, b0-b7", "climb a7 l1 b7", "jump", "start a0", "restart c0 after a miss on c or d" or "covers h1: l1 r3".`);
  }

  function mover(def, line) {
    const words = line.split(/\s+/);
    const name = thing(words.shift());
    // Anything shaped like a place, so that path() can say what is wrong with it.
    const isPlace = w => /^[a-z]+\d+(-[a-z]*\d+)?,?$/i.test(w);
    let n = 0;
    while (n < words.length && isPlace(words[n])) n++;
    if (!n) fail(`"${name}" needs a path, such as a6-a1.`);
    const out = { name, paths: listed(words.slice(0, n).join(' ')).map(path), chance: null, gap: null, overall: false, blocks: false, starts: null, more: 0 };
    for (const part of listed(words.slice(n).join(' '))) {
      let m;
      if ((m = /^chance (\d+)%$/.exec(part))) out.chance = m[1] / 100;
      else if ((m = /^gap (\d+)( overall)?$/.exec(part))) Object.assign(out, { gap: Number(m[1]), overall: Boolean(m[2]) });
      else if (part === 'blocks') out.blocks = true;
      else if ((m = /^starts (\d+)$/.exec(part))) out.starts = Number(m[1]);
      else if ((m = /^(\d+) more each round$/.exec(part))) out.more = Number(m[1]);
      else fail(`Can't read "${part}" for ${name}. Expected "chance 40%", "gap 2", "gap 2 overall", "blocks", "starts 2" or "1 more each round".`);
    }
    if (out.chance !== null && (out.chance <= 0 || out.chance > 1)) fail(`"${name}" needs a chance from 1% to 100%.`);
    if (out.gap !== null && out.starts !== null) fail('"gap" goes with "chance", not with "starts".');
    if (out.starts === 0) fail(`"${name}" starts with none. Give at least 1.`);
    if ((out.chance === null) === (out.starts === null)) fail(`"${name}" needs either a chance, such as "chance 40%", or a number to begin with, such as "starts 2".`);
    if (out.more && out.starts === null) fail(`"more each round" goes with "starts".`);
    def.movers.push(out);
  }

  /** `1-7`: how many numbered shapes. */
  function count(text) {
    const m = /^1-(\d+)$/.exec(text || '');
    return m ? Number(m[1]) : fail(`"${text || ''}" should be a run from 1, such as 1-4.`);
  }

  function counter(def, line) {
    const [name, run, ...rest] = line.split(/\s+/);
    const text = rest.join(' ');
    if (text && text !== 'counts rounds') fail(`Can't read "${text}". A counter can say "counts rounds".`);
    def.counters.push({ name: thing(name), size: count(run), rounds: Boolean(text) });
  }

  function clock(def, line) {
    const [name, run, ...rest] = line.split(/\s+/);
    const parts = listed(rest.join(' '));
    if (!/^over /.test(parts[0] || '')) fail('A clock needs how long it takes, such as "over 180s".');
    let warn = null;
    const timing = parts.filter(part => {
      const m = /^warns from (\d+)$/.exec(part);
      if (m) warn = Number(m[1]);
      return !m;
    });
    def.clocks.push({ name: thing(name), size: count(run), warn, ...easing(timing.join(', ').slice(5)) });
  }

  function action(text) {
    let m;
    if ((m = /^score (\d+)$/.exec(text))) return { do: 'score', points: Number(m[1]) };
    if ((m = /^say "([^"]+)"$/.exec(text))) return { do: 'say', words: m[1] };
    if (['miss', 'stay', 'turn back', 'next round'].includes(text)) return { do: text };
    if (text === 'clear movers') return { do: text };
    if ((m = /^(add|clear|restart) ([a-z]+)$/.exec(text))) return { do: m[1], name: thing(m[2]) };
    if ((m = /^go to (start|[a-z]\d+)$/.exec(text))) return { do: 'go', place: m[1] };
    if ((m = /^show ([a-z]+)( in turn| here)? for (\S+)(?: hiding ([a-z]+(?: and [a-z]+)*))?$/.exec(text)))
      return { do: 'show', name: thing(m[1]), how: (m[2] || '').trim(), ms: time(m[3]), hiding: m[4] ? m[4].split(' and ') : [] };
    return fail(`Can't read "${text}". What a rule can do: ${ACTIONS.join('; ')}.`);
  }

  function rule(def, line, at) {
    let m;
    let event;
    if ((m = /^([a-z]+(?: or [a-z]+)*) (passes|meets) ([a-z]+)( jumping)?\s+/.exec(line)))
      event = { on: m[2], movers: m[1].split(' or '), player: m[3], jumping: Boolean(m[4]) };
    else if ((m = /^([a-z]+(?: or [a-z]+)*) misses ([a-z]+) at ([a-z]\d+(?: or [a-z]\d+)*)\s+/.exec(line)))
      event = { on: 'misses', movers: m[1].split(' or '), player: m[2], places: m[3].split(' or ') };
    else if ((m = /^([a-z]+) reaches row ([a-z])\s+/.exec(line))) event = { on: 'reaches', player: m[1], row: m[2], places: [] };
    else if ((m = /^([a-z]+) reaches ([a-z]\d+(?: or [a-z]\d+)*)\s+/.exec(line))) event = { on: 'reaches', player: m[1], places: m[2].split(' or ') };
    else if ((m = /^([a-z]+) is full\s+/.exec(line))) event = { on: 'full', name: m[1] };
    else if ((m = /^([a-z]+(?: or [a-z]+)*) ends\s+/.exec(line))) event = { on: 'ends', movers: m[1].split(' or ') };
    else if ((m = /^every (\d+) points\s+/.exec(line))) event = { on: 'points', every: Number(m[1]) };
    else fail(`Can't read "${line}". A rule starts with something that happens: ${EVENTS.join('; ')}. What to do comes after it.`);
    // "with plate" and "without plate" go on the end of any event at a place.
    let rest = line.slice(m[0].length);
    const held = /^(with|without) ([a-z]+)\s+/.exec(rest);
    if (held) {
      if (event.on === 'full' || event.on === 'points') fail(`"${held[1]}" goes with passes, meets, misses, ends and reaches.`);
      event[held[1]] = held[2];
      rest = rest.slice(held[0].length);
    }
    if (event.every === 0) fail('"every 0 points" would never stop.');
    // A comma inside a message doesn't end it.
    const actions = (rest.match(/(?:"[^"]*"|[^,"])+/g) || []).map(text => action(text.trim()));
    if (!actions.length) fail('This rule has nothing to do.');
    def.rules.push({ line: at, ...event, actions });
  }

  /** Does everything named exist, and could anyone play this? */
  function check(def, problem, lines) {
    const p = def.player;
    const at = key => lines.get(key) || null;
    if (!def.pace) problem(null, 'The settings need a pace, such as "pace: 800ms".');
    if (!Number.isInteger(def.misses) || def.misses < 1) problem(at('misses'), '"misses" is how many end the game: a whole number, 1 or more.');
    if (!p) return problem(null, 'There is no PLAYER section.');
    if (!p.walk.length) problem(at('player'), 'The player has nowhere to walk.');
    const stands = new Set([...p.walk, ...p.climb].flat());
    for (const [lists, word] of [[p.walk, 'walk'], [p.climb, 'climb']]) {
      const next = new Map();
      const back = new Map();
      for (const list of lists)
        for (let i = 1; i < list.length; i++) {
          const [a, b] = [list[i - 1], list[i]];
          if ((next.has(a) && next.get(a) !== b) || (back.has(b) && back.get(b) !== a)) problem(at(`player ${word}`), `Two "${word}" paths disagree about what is next to ${next.has(a) && next.get(a) !== b ? a : b}.`);
          next.set(a, b);
          back.set(b, a);
        }
    }
    if (!p.start) problem(at('player'), 'The player needs a start.');
    else if (!stands.has(p.start)) problem(at('player start'), `The player starts at ${p.start}, which isn't on a walk or climb.`);
    for (const r of p.restart) if (!stands.has(r.place)) problem(at('player restart'), `The player restarts at ${r.place}, which isn't on a walk or climb.`);
    for (const place of Object.keys(p.covers)) if (!stands.has(place)) problem(at('player covers'), `"covers" names ${place}, which isn't on a walk or climb.`);
    const movers = new Set(def.movers.map(m => m.name));
    const clocks = new Set(def.clocks.map(c => c.name));
    const counters = new Set(def.counters.filter(c => !c.rounds).map(c => c.name));
    const names = [p.name, 'miss', 'score', 'movers', 'row', ...def.movers.map(m => m.name), ...def.clocks.map(c => c.name), ...def.counters.map(c => c.name)];
    names.forEach((name, i) => { if (names.indexOf(name) !== i) problem(at(`thing ${name}`), ['miss', 'score', 'movers', 'row'].includes(name) ? `"${name}" is a name the game keeps for itself.` : `Two things are called "${name}".`); });
    for (const m of def.movers) if (m.starts > m.paths.length) problem(at(`thing ${m.name}`), `${m.name} starts ${m.starts}, but has ${m.paths.length} paths and one fits on each.`);
    const speed = (timing, line, what, least) => {
      for (const { each } of timing.less)
        if (each !== 'round' && !counters.has(each)) problem(line, `"less each ${each}": there is no counter called "${each}". It can also be "round".`);
      if (timing.less.length && timing.min < least) problem(line, `${what} would ease down to nothing. End it with "never under ${what === 'The pace' ? '280' : '30'}" or so, and at least ${least}ms.`);
      if (timing.ms < least) problem(line, `${what} is too short: at least ${least}ms.`);
    };
    if (def.pace) speed(def.pace, at('pace'), 'The pace', 100);
    for (const c of def.clocks) {
      speed(c, at(`thing ${c.name}`), `The clock "${c.name}"`, 1000);
      if (c.warn > c.size) problem(at(`thing ${c.name}`), `"${c.name}" warns from ${c.warn}, but only goes to ${c.size}.`);
    }

    const seen = new Map();
    /** A second rule for the same event would never happen. */
    const once = (r, key, words) => {
      const held = r.with ? ` with ${r.with}` : r.without ? ` without ${r.without}` : '';
      const earlier = seen.get(key) || (held && seen.get(key + held));
      if (earlier) problem(r.line, `This never happens: line ${earlier} already says what to do when ${words}.${held && seen.get(key) ? ` Put this rule, with its "${held.trim()}", above it.` : ''}`);
      else seen.set(key + held, r.line);
    };
    const feeds = new Map(); // a counter to those its "is full" rule adds to
    for (const r of def.rules) {
      const say = message => problem(r.line, message);
      for (const name of r.movers || []) if (!movers.has(name) && !(r.on === 'ends' && clocks.has(name))) say(`There is no mover${r.on === 'ends' ? ' or clock' : ''} called "${name}".`);
      if (r.player && r.player !== p.name) say(`The player is called "${p.name}", not "${r.player}".`);
      for (const name of [r.with, r.without]) if (name && !counters.has(name)) say(`There is no counter called "${name}" to be with or without.`);
      if (r.jumping && !p.jump) say('The player can\'t jump: add "jump" under PLAYER.');
      if (r.on === 'reaches') {
        if (r.row) {
          r.places = [...stands].filter(place => place[0] === r.row);
          if (!r.places.length) say(`The player can't reach row ${r.row}.`);
        }
        for (const place of r.places) {
          if (!stands.has(place)) say(`The player can't reach ${place}.`);
          once(r, `reaches ${place}`, `the player reaches ${place}`);
        }
      }
      for (const name of r.movers || []) {
        const m = def.movers.find(x => x.name === name);
        if (r.on === 'misses')
          for (const place of r.places) {
            if (m && !m.paths.flat().includes(place)) say(`${name} never comes to ${place}.`);
            if (![...stands].some(s => [s, ...(p.covers[s] || [])].includes(place))) say(`The player can never be at ${place}, so every ${name} would be missed there.`);
            once(r, `misses ${name} ${place}`, `the player misses ${name} at ${place}`);
          }
        else {
          if (r.jumping && seen.has(`${r.on} ${name}`)) say(`This never happens: line ${seen.get(`${r.on} ${name}`)} comes first and covers jumping too. Put the "jumping" rule above it.`);
          once(r, `${r.on} ${name}${r.jumping ? ' jumping' : ''}`, `${name} ${r.on}${r.on === 'ends' ? '' : ` ${p.name}`}${r.jumping ? ' jumping' : ''}`);
          if (m && ['passes', 'meets'].includes(r.on) && !m.paths.flat().some(place => [...stands].some(s => [s, ...(p.covers[s] || [])].includes(place)))) say(`${name} never comes to a place where the player can be. Two things touch only at the same place name.`);
        }
      }
      if (r.on === 'ends' && r.movers.some(name => clocks.has(name)))
        for (const name of r.movers.filter(x => clocks.has(x))) if (!r.actions.some(a => a.do === 'restart' && a.name === name)) say(`The clock "${name}" would stop for good. Say "restart ${name}".`);
      if (r.on === 'full') {
        if (!counters.has(r.name)) say(`There is no counter called "${r.name}"${def.counters.some(c => c.name === r.name) ? ' that fills: it counts rounds' : ''}.`);
        else if (!r.actions.some(a => a.do === 'clear' && a.name === r.name)) say(`"${r.name}" would stay full, and this would happen again each time it is added to. Say "clear ${r.name}".`);
        once(r, `full ${r.name}`, `${r.name} is full`);
        feeds.set(r.name, { line: r.line, to: r.actions.filter(a => a.do === 'add').map(a => a.name) });
      }
      if (r.on === 'points') once(r, `points ${r.every}`, `another ${r.every} points are scored`);
      if (r.actions.some(a => a.do === 'say') && !r.actions.some(a => a.do === 'show' || a.do === 'miss')) say('A message needs time to be read: "say" goes with "miss" or "show".');
      for (const a of r.actions) {
        if ((a.do === 'add' || a.do === 'clear') && !counters.has(a.name)) say(`There is no counter called "${a.name}" to ${a.do}.`);
        if (a.do === 'restart' && !clocks.has(a.name)) say(`There is no clock called "${a.name}".`);
        if (a.do === 'go' && a.place !== 'start' && !stands.has(a.place)) say(`The player can't stand at ${a.place}.`);
        if (a.do === 'turn back' && r.on !== 'passes') say('"turn back" only works when a mover passes the player.');
        for (const name of a.hiding || []) if (!names.includes(name)) say(`There is nothing called "${name}" to hide.`);
        if (a.how === 'here' && !['passes', 'meets', 'misses', 'ends', 'reaches'].includes(r.on)) say('"here" needs a rule that happens at a place.');
        if (a.how === 'here' && r.on === 'ends' && r.movers.some(name => clocks.has(name))) say('"here" needs a place, and a clock has none.');
      }
    }
    // Counters that fill each other for ever would freeze the page.
    for (const [name, { line }] of feeds) {
      const reached = new Set();
      const follow = from => { for (const to of (feeds.get(from) || { to: [] }).to) if (!reached.has(to)) { reached.add(to); follow(to); } };
      follow(name);
      if (reached.has(name)) problem(line, `"${name}" fills itself again when it is full, which could go on for ever.`);
    }
    if (!def.rules.some(r => r.actions.some(a => a.do === 'miss'))) problem(null, 'Nobody can lose: no rule has "miss".');
    const known = shapes(def);
    const turns = def.rules.flatMap(r => r.actions).filter(a => a.how === 'in turn').map(a => a.name);
    for (const name of def.opening) if (!known.has(name) && !/^score-\d+-[a-g]$/.test(name) && !turns.includes(name.replace(/-\d+$/, ''))) problem(at('opening'), `OPENING names "${name}", which isn't a shape in this game.`);
  }

  function parse(text) {
    const problems = [];
    const problem = (line, message) => problems.push({ line, message });
    const def = { title: '', picture: '', ready: 'Press Start', over: 'Game over. Press Start', labels: {}, misses: 3, pace: null, player: null, movers: [], counters: [], clocks: [], rules: [], opening: [] };
    // Where each thing was written, for problems found once everything is read.
    const lines = new Map();
    let where = 'top';
    text.split('\n').forEach((raw, i) => {
      const line = uncommented(raw);
      if (!line) return;
      try {
        if (line === '---' && (where === 'top' || where === 'header')) where = where === 'top' ? 'header' : 'body';
        else if (where === 'header') {
          header(def, line);
          lines.set(line.split(':')[0], i + 1);
        }
        else if (/^[`~]{3}/.test(line)) fail('Leave out the ``` lines: give only what is between them.');
        else if (/^[A-Z]{3,}\b/.test(line) && !SECTIONS.includes(line.split(/\s+/)[0])) {
          const word = line.split(/\s+/)[0];
          const near = SECTIONS.find(name => name.slice(0, 4) === word.slice(0, 4));
          where = 'unknown';
          fail(`There is no section called ${word}. ${near ? `Did you mean ${near}?` : `The sections are ${SECTIONS.join(', ')}.`}`);
        } else if (where === 'unknown') return;
        else if (SECTIONS.includes(line.split(/\s+/)[0])) {
          const [section, name, ...more] = line.split(/\s+/);
          where = section;
          if (section === 'PLAYER') {
            if (def.player) fail('A game has one PLAYER.');
            lines.set('player', i + 1);
            def.player = { name: thing(name), walk: [], climb: [], jump: false, start: null, restart: [], covers: {} };
          } else if (name) fail(`Nothing goes after ${section} on its line.`);
          if (more.length) fail(`Can't read "${more.join(' ')}".`);
        } else if (where === 'PLAYER') {
          player(def, line);
          lines.set(`player ${line.split(/\s+/)[0]}`, i + 1);
        } else if (where === 'MOVERS' || where === 'COUNTERS' || where === 'CLOCK') {
          ({ MOVERS: mover, COUNTERS: counter, CLOCK: clock })[where](def, line);
          lines.set(`thing ${line.split(/\s+/)[0]}`, i + 1);
        }
        else if (where === 'RULES') rule(def, line, i + 1);
        else if (where === 'OPENING') {
          def.opening.push(...line.split(/\s+/));
          if (!lines.has('opening')) lines.set('opening', i + 1);
        }
        else fail(`"${line}" comes before any section. The sections are ${SECTIONS.join(', ')}.`);
      } catch (error) {
        if (!(error instanceof Fault)) throw error;
        problem(i + 1, error.message);
      }
    });
    if (!problems.length) check(def, problem, lines);
    return { def, problems };
  }

  /** The shapes a game needs, each as the name the drawing must use. */
  function shapes(def) {
    const p = def.player;
    const out = new Set();
    for (const place of [...p.walk, ...p.climb].flat()) out.add(`${p.name}-${place}`);
    if (p.jump) for (const place of p.walk.flat()) out.add(`${p.name}-${place}-jump`);
    for (const m of def.movers) for (const place of m.paths.flat()) out.add(`${m.name}-${place}`);
    for (const c of [...def.counters, ...def.clocks, { name: 'miss', size: def.misses }])
      for (let i = 1; i <= c.size; i++) out.add(`${c.name}-${i}`);
    const ends = m => m.paths.flatMap(q => m.starts === null ? [q[q.length - 1]] : [q[0], q[q.length - 1]]);
    for (const r of def.rules)
      for (const a of r.actions) {
        if (a.do !== 'show') continue;
        if (a.how === '') out.add(a.name);
        else if (a.how === 'in turn') out.add(`${a.name}-1`);
        else if (r.on === 'reaches' || r.on === 'misses') for (const place of r.places) out.add(`${a.name}-${place}`);
        else for (const m of def.movers) {
          if (!r.movers.includes(m.name)) continue;
          for (const place of r.on === 'ends' ? ends(m) : m.paths.flat().filter(q => [...p.walk, ...p.climb].flat().some(w => [w, ...(p.covers[w] || [])].includes(q)))) out.add(`${a.name}-${place}`);
        }
      }
    return out;
  }

  /** What a drawing's shape names get wrong for this game. */
  function compare(def, drawn) {
    const needed = shapes(def);
    const have = new Set(drawn);
    const turns = def.rules.flatMap(r => r.actions).filter(a => a.how === 'in turn').map(a => a.name);
    const extra = name => {
      const [first, n, bar] = name.split('-');
      return (first === 'score' && /^\d+$/.test(n) && /^[a-g]$/.test(bar)) || (turns.includes(first) && /^\d+$/.test(n) && !bar);
    };
    return {
      missing: [...needed].filter(name => !have.has(name)),
      unused: [...have].filter(name => !needed.has(name) && !extra(name)),
      opening: def.opening.filter(name => !have.has(name)),
    };
  }

  /** The buttons a game has a use for, by the names the drawing gives them. */
  function controls(def) {
    const { walk, climb, jump } = def.player;
    return [...(walk.length ? ['left', 'right'] : []), ...(climb.length ? ['up', 'down'] : []), ...(jump ? ['jump'] : []), 'start', 'sound'];
  }

  root.LcdParse = { parse, shapes, compare, controls };
})(globalThis);
