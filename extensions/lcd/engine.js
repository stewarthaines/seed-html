// Plays any game parse.js can read. No DOM: segments() says which shapes are on.
// Runs as a classic script in a book and in Node for the tests.
(function (root) {
  'use strict';
  const EARLY_JUMP_MS = 350; // an early jump is kept briefly, so a double tap doesn't jump twice
  const FAIR_MS = 500; // nothing passes the player sooner than this after they step up to it
  const REST_MS = 150;
  const MISS_MS = 1400;
  const MOST_ACTIONS = 200; // in one moment; more means rules setting each other off
  const TURN_MS = 200; // for shapes shown in turn
  const DIGITS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
  const LONGEST_CYCLE = 5000; // steps before movers that go to and fro are all back where they began
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const cycleOf = paths => paths.map(places => 2 * (places.length - 1)).reduce((a, b) => (a * b) / gcd(a, b), 1);

  class Game {
    /** `turns` says how many shapes each "in turn" name has; `digits`, how many the score has. */
    constructor(def, { random = Math.random, digits = 4, turns = {} } = {}) {
      this.def = def;
      this.random = random;
      this.digits = digits;
      this.turns = turns;
      this.known = new Map();
      this.map();
      this.reset();
      this.state = 'ready';
    }

    map() {
      const { player, movers, rules } = this.def;
      this.ways = { left: new Map(), right: new Map(), up: new Map(), down: new Map() };
      const join = (lists, on, back) => {
        for (const list of lists)
          for (let i = 1; i < list.length; i++) {
            this.ways[on].set(list[i - 1], list[i]);
            this.ways[back].set(list[i], list[i - 1]);
          }
      };
      join(player.walk, 'right', 'left');
      join(player.climb, 'up', 'down');
      this.floor = new Set(player.walk.flat());
      // Paths that end in the same row move together; the rows take turns.
      this.paths = movers.flatMap(mover => mover.paths.map(places => ({ mover, places, on: [] })));
      const rows = new Map();
      for (const path of this.paths) {
        const row = path.places[path.places.length - 1][0];
        rows.set(row, [...(rows.get(row) || []), path]);
      }
      this.groups = [...rows.keys()].sort().map(row => rows.get(row));
      // A miss pauses on what its rule shows, or else on the player blinking.
      this.rules = rules.map(rule => {
        const actions = [...rule.actions];
        const miss = actions.findIndex(a => a.do === 'miss');
        const costs = miss >= 0;
        const stays = actions.some(a => a.do === 'stay');
        if (costs) {
          let shown = actions.findIndex(a => a.do === 'show');
          if (shown < 0) actions.splice(miss + 1, 0, { do: 'blink', ms: MISS_MS, hiding: [] });
          if (shown < miss) shown = miss + (shown < 0 ? 1 : 0);
          actions.splice(shown + 1, 0, { do: 'after miss', stays });
        }
        const said = actions.find(a => a.do === 'say');
        return { ...rule, actions: actions.filter(a => a !== said), said: said ? said.words : '', costs, stays, shows: rule.actions.some(a => a.do === 'show') };
      });
    }

    reset() {
      this.score = 0;
      this.misses = 0;
      this.round = 0;
      this.counts = Object.fromEntries(this.def.counters.map(c => [c.name, 0]));
      this.clocks = this.def.clocks.map(clock => ({ clock, at: 0, since: 0 }));
      this.sounds = [];
      this.queue = [];
      this.happened = new Set(); // lines of the rules that have, for check-game.mjs
      this.sweep = false;
      this.pause = null;
      this.put(this.def.player.start);
      this.clearMovers();
    }

    put(at) {
      this.player = { at, air: 0, rest: 0, here: 0 };
      this.early = null;
    }

    clearMovers() {
      for (const path of this.paths) path.on = [];
      this.sinceStep = 0;
      this.phase = 0;
      for (const mover of this.def.movers) if (mover.starts !== null) this.topUp(mover);
    }

    eased({ ms, less, min }) {
      return Math.max(min, less.reduce((left, { by, each }) => left - by * (each === 'round' ? this.round : this.counts[each]), ms));
    }

    get stepMs() {
      return this.eased(this.def.pace);
    }

    start() {
      this.reset();
      this.enter('play');
      this.sounds.push('start');
    }

    enter(state) {
      this.state = state;
      this.stateMs = 0;
    }

    // --- The player ----------------------------------------------------------

    press(action) {
      if (this.state === 'ready' || this.state === 'over') {
        if (action === 'start' || action === 'jump') this.start();
        return;
      }
      if (this.state !== 'play') return;
      const p = this.player;
      if (p.air > 0 || (action === 'jump' && p.rest > 0)) {
        this.early = { action, ms: action === 'jump' ? EARLY_JUMP_MS : Infinity };
        return;
      }
      this.early = null;
      if (action === 'jump') {
        if (!this.def.player.jump || !this.floor.has(p.at)) return;
        // Long enough that a mover right in front always passes underneath.
        p.air = this.stepMs + 60;
        this.sounds.push('jump');
        return;
      }
      const to = this.ways[action] && this.ways[action].get(p.at);
      if (!to || this.blocked(p.at, to)) return;
      p.at = to;
      p.here = 0;
      this.sounds.push('move');
      for (const path of this.paths) if (this.state === 'play') this.meet(path);
      if (this.state !== 'play') return;
      const rule = this.rules.find(r => r.on === 'reaches' && r.places.includes(to) && this.holds(r));
      if (rule) this.fire(rule, to);
    }

    /** Act on a press that came too early, once the player is ready for it. */
    pressEarly(ms) {
      if (!this.early) return;
      const { action } = this.early;
      this.early.ms -= ms;
      if (this.early.ms <= 0) this.early = null;
      else if (this.player.air === 0 && (action !== 'jump' || this.player.rest === 0)) this.press(action);
    }

    /** The places the player is in: usually one, more where a stance covers several. */
    covered() {
      return this.coversAt(this.player.at);
    }
    coversAt(at) {
      return [at, ...(this.def.player.covers[at] || [])];
    }

    /** The mover on a path that is at the player's place, if any. */
    facing(path) {
      const covered = this.covered();
      return path.on.find(m => covered.includes(path.places[m.i]));
    }

    /** A mover stands between its place and the one it came from. */
    blocked(a, b) {
      return this.paths.some(({ mover, places, on }) => mover.blocks && on.some(m => {
        const at = places[m.i];
        if (at !== a && at !== b) return false;
        const other = at === a ? b : a;
        const behind = places[m.i - m.dir];
        return behind === undefined ? other !== places[m.i + m.dir] : other === behind;
      }));
    }

    // --- Movers --------------------------------------------------------------

    /** Is what a rule's "with" or "without" asks for so? */
    holds(rule) {
      return (!rule.with || this.counts[rule.with] > 0) && (!rule.without || !this.counts[rule.without]);
    }

    touch(on, mover) {
      const jumping = this.player.air > 0;
      return this.rules.find(r => r.on === on && r.movers.includes(mover.name) && (!r.jumping || jumping) && this.holds(r)
        // A jump is a way out of anything that passes, whether or not it earns something.
        && !(jumping && on === 'passes' && r.costs && !r.jumping));
    }

    meet(path) {
      const m = this.facing(path);
      const rule = m && this.touch('meets', path.mover);
      if (rule) this.fire(rule, path.places[m.i]);
    }

    stepGroup(index) {
      const after = [];
      let ticks = false;
      const moved = [];
      for (const path of this.groups[index]) {
        const { places, mover } = path;
        const front = this.facing(path);
        const rule = front && this.touch('passes', mover);
        if (rule && rule.costs) {
          // It waits for a player who has only just stepped up to it.
          if (this.player.here < FAIR_MS) continue;
          this.fire(rule, places[front.i]);
          return;
        }
        if (rule) {
          after.push([rule, places[front.i]]);
          if (rule.actions.some(a => a.do === 'turn back')) front.dir = -front.dir;
        }
        const missed = path.on.find(m => m !== front && this.missedAt(mover, places[m.i]));
        if (missed) {
          const lost = this.missedAt(mover, places[missed.i]);
          if (lost.costs) {
            this.fire(lost, places[missed.i]);
            return;
          }
          after.push([lost, places[missed.i]]);
        }
        const wasEmpty = !path.on.length;
        path.on = path.on.filter(m => {
          if (places[m.i + m.dir] !== undefined) {
            m.i += m.dir;
            return true;
          }
          const ends = !(rule && m === front) && m !== missed && this.rules.find(r => r.on === 'ends' && r.movers.includes(mover.name) && this.holds(r));
          if (ends) after.push([ends, places[m.i]]);
          return false;
        });
        moved.push(path);
        if (mover.chance !== null && !mover.overall && (mover.gap === null ? wasEmpty : path.on.every(m => m.i >= mover.gap)) && this.open(path) && this.random() < mover.chance)
          path.on.push({ i: 0, dir: 1 });
      }
      for (const mover of new Set(moved.map(path => path.mover))) {
        if (mover.overall) this.enterOne(mover, moved.filter(path => path.mover === mover));
        if (mover.starts !== null) this.topUp(mover);
      }
      for (const [rule, place] of after) if (this.state === 'play') this.fire(rule, place);
      for (const path of moved) {
        if (this.state === 'play') this.meet(path);
        ticks = ticks || path.on.length > 0;
      }
      if (ticks) this.sounds.push(`tick${index}`);
    }

    /** The rule for a mover leaving a place where the player should have been. */
    missedAt(mover, place) {
      return this.rules.find(r => r.on === 'misses' && r.movers.includes(mover.name) && r.places.includes(place) && this.holds(r));
    }

    /** Nothing enters at the player's place or right beside it. */
    open({ places: [first] }) {
      const near = [this.player.at, this.ways.left.get(this.player.at), this.ways.right.get(this.player.at)];
      return !near.includes(first);
    }

    /** One entry shared by all of a mover's paths. */
    enterOne(mover, moved) {
      const all = this.paths.filter(path => path.mover === mover);
      if (!all.every(path => path.on.every(m => m.i >= mover.gap))) return;
      const free = moved.filter(path => this.open(path));
      if (!free.length || this.random() >= mover.chance) return;
      free[Math.floor(this.random() * free.length)].on.push({ i: 0, dir: 1 });
    }

    /** Keep the right number of always-present movers going, only ever where every landing can be reached. */
    topUp(mover) {
      const paths = this.paths.filter(path => path.mover === mover);
      const wanted = Math.min(paths.length, mover.starts + mover.more * this.round);
      while (paths.filter(path => path.on.length).length < wanted) {
        const now = paths.filter(path => path.on.length).map(path => ({ path, ...path.on[0] }));
        const choices = [];
        for (const path of paths) {
          if (path.on.length) continue;
          for (let i = 1; i < path.places.length - 1; i++)
            for (const dir of [1, -1]) if (this.playable([...now, { path, i, dir }])) choices.push({ path, i, dir });
        }
        // With none, the next steps bring a new chance.
        if (!choices.length) return;
        const { path, i, dir } = choices[Math.floor(this.random() * choices.length)];
        path.on = [{ i, dir }];
      }
    }

    /** Where the player must stand to meet a place, and how far apart two places are. */
    stances(place) {
      return [...this.floor].filter(at => this.coversAt(at).includes(place));
    }
    apart(a, b) {
      for (const way of ['left', 'right']) for (let at = a, n = 0; at; at = this.ways[way].get(at), n++) if (at === b) return n;
      return Infinity;
    }

    /** Can one player, moving one place a step, be at every landing of movers that go to and fro? */
    playable(movers) {
      // The same few arrangements come up again and again.
      const key = movers.map(({ path, i, dir }) => `${this.paths.indexOf(path)} ${i} ${dir}`).sort().join();
      if (!this.known.has(key)) this.known.set(key, this.reachable(movers));
      return this.known.get(key);
    }
    reachable(movers) {
      const cycle = cycleOf(movers.map(({ path }) => path.places));
      const landings = new Map();
      for (const { path, i, dir } of movers) {
        const last = path.places.length - 1;
        let end = dir > 0 ? last : 0;
        for (let t = Math.abs(end - i); t <= cycle * 2; t += last) {
          landings.set(t, [...(landings.get(t) || []), path.places[end]]);
          end = last - end;
        }
      }
      let can = null;
      let then = 0;
      for (const t of [...landings.keys()].sort((a, b) => a - b)) {
        let here = [...this.floor].filter(at => landings.get(t).every(place => this.stances(place).includes(at)));
        if (can) here = here.filter(at => can.some(from => this.apart(from, at) <= t - then));
        if (!here.length) return false;
        can = here;
        then = t;
      }
      return true;
    }

    // --- Rules ---------------------------------------------------------------

    fire(rule, place) {
      this.happened.add(rule.line);
      if (rule.stays) {
        Object.assign(this.player, { air: 0, rest: 0 });
        this.early = null;
      }
      this.queue.unshift(...rule.actions.map(a => ({ ...a, at: place, costs: rule.costs, shows: rule.shows, said: rule.said })));
      this.next();
    }

    find(on, test) {
      for (const rule of this.rules.filter(r => r.on === on && test(r)).reverse()) {
        this.happened.add(rule.line);
        this.queue.unshift(...rule.actions.map(a => ({ ...a, costs: rule.costs, shows: rule.shows, said: rule.said })));
      }
    }

    next() {
      for (let n = 0; this.queue.length; n++) {
        if (n === MOST_ACTIONS) {
          console.warn('LCD game: rules set each other off without end; stopped.');
          this.queue = [];
          break;
        }
        const a = this.queue.shift();
        if (a.do === 'score') this.add(a);
        else if (a.do === 'miss') this.misses += 1;
        else if (a.do === 'add') {
          const { size } = this.def.counters.find(c => c.name === a.name);
          this.counts[a.name] = Math.min(size, this.counts[a.name] + 1);
          if (this.counts[a.name] === size) this.find('full', r => r.name === a.name);
        } else if (a.do === 'clear') this.counts[a.name] = 0;
        else if (a.do === 'restart') Object.assign(this.clocks.find(c => c.clock.name === a.name), { at: 0, since: 0 });
        else if (a.do === 'clear movers') this.sweep = true;
        else if (a.do === 'next round') this.round += 1;
        else if (a.do === 'go') this.put(a.place === 'start' ? this.def.player.start : a.place);
        else if (a.do === 'after miss') {
          this.sweep = true;
          if (this.misses >= this.def.misses) {
            this.queue = [];
            this.pause = null;
            this.enter('over');
            this.sounds.push('over');
            return;
          }
          if (!a.stays) {
            const again = this.def.player.restart.find(r => r.rows.includes(this.player.at[0]));
            this.put(again ? again.place : this.def.player.start);
          }
        } else if (a.do === 'show' || a.do === 'blink') {
          this.pause = a;
          this.enter('pause');
          this.sounds.push(a.costs ? 'miss' : a.how === 'in turn' ? 'win' : 'done');
          return;
        }
      }
      if (this.state === 'pause') {
        this.pause = null;
        this.enter('play');
      }
      if (this.sweep) this.clearMovers();
      this.sweep = false;
    }

    add({ points, shows }) {
      const before = this.score;
      this.score = Math.min(10 ** this.digits - 1, before + points);
      if (!shows) this.sounds.push('score');
      this.find('points', r => Math.floor(this.score / r.every) > Math.floor(before / r.every));
    }

    // --- Time ----------------------------------------------------------------

    update(ms) {
      this.stateMs = (this.stateMs || 0) + ms;
      if (this.state === 'pause' && this.stateMs >= this.pause.ms) return this.next();
      if (this.state !== 'play') return;
      const p = this.player;
      p.rest = Math.max(0, p.rest - ms);
      p.here += ms;
      this.sinceStep += ms;
      const turns = this.groups.length;
      while (this.state === 'play' && turns && this.sinceStep >= this.stepMs / turns) {
        this.sinceStep -= this.stepMs / turns;
        const phase = this.phase;
        this.phase = (phase + 1) % turns;
        this.stepGroup(phase);
      }
      if (this.state === 'play' && p.air > 0) {
        p.air = Math.max(1, p.air - ms);
        // Stay up until whatever is in front has gone past.
        if (p.air <= 1 && !this.paths.some(path => this.facing(path) && this.rules.some(r => r.on === 'passes' && r.movers.includes(path.mover.name)))) {
          p.air = 0;
          p.rest = REST_MS;
        }
      }
      if (this.state === 'play') this.pressEarly(ms);
      for (const c of this.clocks) if (this.state === 'play') this.run(c, ms);
    }

    run(c, ms) {
      c.since += ms;
      if (c.since < this.eased(c.clock) / c.clock.size) return;
      c.since = 0;
      c.at += 1;
      if (c.at === c.clock.size) {
        const rule = this.rules.find(r => r.on === 'ends' && r.movers.includes(c.clock.name) && this.holds(r));
        if (rule) this.fire(rule);
        else c.at = 0;
      } else if (this.warning(c)) this.sounds.push('warn');
    }

    warning(c) {
      return c.clock.warn !== null && c.at + 1 >= c.clock.warn;
    }

    /** The words to show just now. */
    get message() {
      return { ready: this.def.ready, over: this.def.over, pause: this.pause && this.pause.said }[this.state] || '';
    }

    takeSounds() {
      return this.sounds.splice(0);
    }

    // --- What is lit ---------------------------------------------------------

    segments() {
      const on = new Set();
      const { pause, player: p } = this;
      const hidden = pause ? pause.hiding : [];
      const name = this.def.player.name;
      const blinked = pause && pause.do === 'blink' && Math.floor(this.stateMs / 175) % 2 === 1;
      if (!hidden.includes(name) && !blinked) on.add(`${name}-${p.at}${p.air > 0 ? '-jump' : ''}`);
      for (const { mover, places, on: movers } of this.paths)
        if (!hidden.includes(mover.name)) for (const m of movers) on.add(`${mover.name}-${places[m.i]}`);
      for (const { name: counter, size, rounds } of this.def.counters)
        if (!hidden.includes(counter))
          for (let i = 1; i <= Math.min(size, rounds ? this.round + 1 : this.counts[counter]); i++) on.add(`${counter}-${i}`);
      for (let i = 1; i <= this.misses; i++) on.add(`miss-${i}`);
      for (const c of this.clocks) {
        const dark = this.state === 'play' && this.warning(c) && c.since % 600 >= 420;
        if (c.at < c.clock.size && !hidden.includes(c.clock.name) && !dark) on.add(`${c.clock.name}-${c.at + 1}`);
      }
      if (pause && pause.do === 'show') {
        if (pause.how === 'in turn') {
          // One by one, then all of them flashing.
          const all = this.turns[pause.name] || 1;
          const beat = Math.floor(this.stateMs / TURN_MS);
          for (let i = 0; i < all; i++) if (beat >= all + 2 ? (beat - all) % 2 === 0 : i <= beat) on.add(`${pause.name}-${i + 1}`);
        } else on.add(pause.how === 'here' ? `${pause.name}-${pause.at}` : pause.name);
      }
      String(this.score).split('').reverse().forEach((digit, i) => {
        for (const bar of DIGITS[digit]) on.add(`score-${this.digits - i}-${bar}`);
      });
      return on;
    }
  }

  /** What stops a game being playable that only running it can tell. */
  function unplayable(def) {
    const kept = def.movers.filter(mover => mover.starts !== null);
    // Checked first, since a game with one of these would take too long even to begin.
    const long = kept.filter(mover => cycleOf(mover.paths) > LONGEST_CYCLE);
    if (long.length) return long.map(mover => `The paths of "${mover.name}" have lengths that fit together too rarely to check. Try 11, 9 and 7 places.`);
    const game = new Game(def, { random: () => 0 });
    const problems = [];
    for (const mover of kept) {
      const paths = game.paths.filter(path => path.mover === mover);
      const wanted = mover.more ? paths.length : mover.starts;
      /** Adds a mover on each path in turn, or leaves it empty, until enough are going. */
      const fill = (at, going) => {
        if (going.length >= wanted) return true;
        if (at === paths.length || going.length + paths.length - at < wanted) return false;
        const path = paths[at];
        for (let i = 1; i < path.places.length - 1; i++)
          for (const dir of [1, -1]) {
            const more = [...going, { path, i, dir }];
            if (game.playable(more) && fill(at + 1, more)) return true;
          }
        return fill(at + 1, going);
      };
      if (!fill(0, [])) problems.push(`Nobody could keep ${wanted} going of "${mover.name}", because some always land too close together. Try paths of other lengths; 11, 9 and 7 places work.`);
    }
    return problems;
  }

  root.LcdGame = { Game, unplayable };
})(globalThis);
