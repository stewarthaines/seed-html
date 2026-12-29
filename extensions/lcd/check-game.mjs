// Checks a game's rules, then has simple players try it:
//   node check-game.mjs game.lcd
//   node check-game.mjs game.lcd game.svg --pictures folder
//   node check-game.mjs game.lcd --games 20     steadier numbers, more slowly
// Prints what is wrong, how each player got on, and warnings. Given a drawing, it
// checks that too, and with --pictures shows it: the opening, and every shape lit.
// The rules need only Node; a drawing needs Playwright (check-drawing.mjs).
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import './parse.js';
import './engine.js';
const { parse, shapes } = globalThis.LcdParse;
const { Game, unplayable } = globalThis.LcdGame;

const GAMES = 6; // for each player
const LONGEST = 300; // seconds a game may last
const LONGEST_BLIND = 600; // the same for players who don't look: they are quick to run
const FRAME = 40; // ms

function randoms(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The buttons this game has a use for. */
function buttons(def) {
  const out = [];
  if (def.player.walk.length) out.push('left', 'right');
  if (def.player.climb.length) out.push('up', 'down');
  if (def.player.jump) out.push('jump');
  return out;
}

/** The same moment in another game, whose luck from here on is its own. */
function copy(game, into, random) {
  into.random = random;
  for (const key of ['score', 'misses', 'round', 'sinceStep', 'phase', 'state', 'stateMs', 'pause', 'sweep']) into[key] = game[key];
  into.player = { ...game.player };
  into.early = game.early && { ...game.early };
  into.counts = { ...game.counts };
  into.queue = game.queue.map(a => ({ ...a }));
  into.clocks.forEach((c, i) => Object.assign(c, { at: game.clocks[i].at, since: game.clocks[i].since }));
  into.paths.forEach((path, i) => { path.on = game.paths[i].on.map(m => ({ ...m })); });
  into.sounds = [];
  into.happened = new Set();
  return into;
}

const GOOD = ['score', 'add', 'next round'];
const goalRules = def => def.rules.filter(r => r.on === 'reaches' && r.actions.some(a => GOOD.includes(a.do) || a.do === 'restart'));

/**
 * Moves from every place to the nearest one worth reaching just now, which can
 * depend on what the player is holding, or on a clock that is half gone.
 */
function goalFinder(def, game) {
  const known = new Map();
  return now => {
    const rules = goalRules(def).filter(r => now.holds(r) && r.actions.some(a =>
      GOOD.includes(a.do) || (a.do === 'restart' && now.clocks.some(c => c.clock.name === a.name && c.at >= c.clock.size / 2))));
    const key = rules.map(r => r.line).join();
    if (!known.has(key)) known.set(key, distances(rules, game));
    return known.get(key);
  };
}
function distances(rules, game) {
  const goals = rules.flatMap(r => r.places);
  const far = new Map(goals.map(place => [place, 0]));
  const queue = [...goals];
  while (queue.length) {
    const at = queue.shift();
    for (const way of ['left', 'right', 'up', 'down'])
      for (const [from, to] of game.ways[way]) if (to === at && !far.has(from)) { far.set(from, far.get(at) + 1); queue.push(from); }
  }
  return far;
}

/** Is something about to pass the player that a jump would clear? */
const jumpable = game => game.player.air === 0 && game.paths.some(path => {
  const rule = game.facing(path) && game.touch('passes', path.mover);
  return rule && rule.costs;
});

/** Makes straight for the goal, jumping what is in front but watching nothing else. */
function hurried(def) {
  const find = goalFinder(def, new Game(def));
  return game => {
    const far = find(game);
    if (def.player.jump && jumpable(game)) return 'jump';
    let best = null;
    for (const way of ['left', 'right', 'up', 'down']) {
      const away = far.get(game.ways[way].get(game.player.at));
      if (away !== undefined && (!best || away < best.away)) best = { way, away };
    }
    return best && best.way;
  };
}

/**
 * Looks ahead: tries each place it could get to in three presses, or by walking
 * on in one direction, and jumping, against luck that need not be the luck to come.
 */
function careful(def, every, seed) {
  const guess = new Game(def);
  const find = goalFinder(def, guess);
  const luck = randoms(seed + 5000);
  const plans = at => {
    const out = [{ presses: [], at }];
    const seen = new Set([at]);
    for (let i = 0; i < out.length; i++)
      for (const way of ['left', 'right', 'up', 'down']) {
        const to = guess.ways[way].get(out[i].at);
        if (to && !seen.has(to) && (out[i].presses.length < 3 || (out[i].presses.length < 8 && out[i].presses.every(p => p === way)))) { seen.add(to); out.push({ presses: [...out[i].presses, way], at: to }); }
      }
    if (def.player.jump) out.push({ presses: ['jump'], at });
    return out;
  };
  // While it imagines waiting, it still jumps what is about to hit it.
  const inDanger = g => def.player.jump && jumpable(g);
  return game => {
    if (game.player.air > 0) return null;
    const far = find(game);
    const held = Object.values(game.counts).reduce((a, b) => a + b, 0);
    let best = null;
    const seeds = Math.floor(luck() * 1e9);
    for (const plan of plans(game.player.at)) {
      copy(game, guess, randoms(seeds));
      let first = null;
      const ahead = Math.max(Math.min(4000, 4 * game.stepMs), plan.presses.length * every + 1.5 * game.stepMs);
      for (let ms = 0; ms < ahead && guess.state === 'play'; ms += FRAME) {
        if (ms % every < FRAME) {
          const press = plan.presses[Math.floor(ms / every)] || (inDanger(guess) ? 'jump' : null);
          if (press) guess.press(press);
          if (ms === 0) first = press;
        }
        guess.update(FRAME);
      }
      const worth = -1000 * (guess.misses - game.misses) + 10 * (guess.score - game.score) + 5 * Math.max(0, Object.values(guess.counts).reduce((a, b) => a + b, 0) - held) - (far.get(guess.player.at) ?? 0) - 0.1 * plan.presses.length;
      if (!best || worth > best.worth) best = { worth, press: first };
    }
    return best.press;
  };
}

/** One game: how it went, which rules happened, where the player stood. */
function play(def, player, every, seed, longest) {
  const game = new Game(def, { random: randoms(seed) });
  const happened = new Set();
  const stood = new Set();
  const costs = new Map(); // lives lost, by the line of the rule
  const fire = game.fire;
  game.fire = function (rule, place) {
    if (rule.costs) costs.set(rule.line, (costs.get(rule.line) || 0) + 1);
    return fire.call(this, rule, place);
  };
  game.press('start');
  const times = new Map(); // how often each rule happened, by its line
  game.happened.add = line => {
    times.set(line, (times.get(line) || 0) + 1);
    return Set.prototype.add.call(game.happened, line);
  };
  let ms = 0;
  let wait = 0;
  for (; ms < longest * 1000 && game.state !== 'over'; ms += FRAME) {
    wait -= FRAME;
    if (wait <= 0 && game.state === 'play') {
      const press = player && player(game);
      if (press) game.press(press);
      wait = every;
    }
    game.update(FRAME);
    stood.add(game.player.at);
  }
  for (const line of game.happened) happened.add(line);
  return { seconds: ms / 1000, score: game.score, lost: game.state === 'over', round: game.round, happened, stood, costs, times };
}

const middle = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** Fewer and shorter games (`games`, `share` of the time) are quicker, and see less. */
export function check(text, { games: count = GAMES, share = 1 } = {}) {
  const { def, problems } = parse(text);
  if (!problems.length) problems.push(...unplayable(def).map(message => ({ line: null, message })));
  if (problems.length) return { def, problems, players: [], warnings: [], notes: [] };
  const keys = buttons(def);
  const players = [
    ['does nothing', () => null, 200, LONGEST_BLIND],
    ...keys.map(key => [`only presses ${key}`, () => () => key, 200, LONGEST_BLIND]),
    ['presses anything', seed => { const pick = randoms(seed + 900); return () => keys[Math.floor(pick() * keys.length)]; }, 200, LONGEST_BLIND],
    ...(goalRules(def).length ? [['hurries', () => hurried(def), 200]] : []),
    ['careful, slow', seed => careful(def, 450, seed), 450],
    ['careful, quick', seed => careful(def, 200, seed), 200],
  ].map(([name, make, every, longest = LONGEST]) => {
    const games = Array.from({ length: count }, (_, i) => play(def, make(i + 1), every, i + 1, longest * share));
    return {
      name,
      seconds: middle(games.map(g => g.seconds)),
      score: middle(games.map(g => g.score)),
      round: middle(games.map(g => g.round)),
      seconds1: Math.min(...games.map(g => g.seconds)),
      seconds2: Math.max(...games.map(g => g.seconds)),
      costs: games.reduce((all, g) => { for (const [line, n] of g.costs) all.set(line, (all.get(line) || 0) + n); return all; }, new Map()),
      times: games.reduce((all, g) => { for (const [line, n] of g.times) all.set(line, (all.get(line) || 0) + n / count); return all; }, new Map()),
      survived: games.filter(g => !g.lost).length,
      happened: new Set(games.flatMap(g => [...g.happened])),
      stood: new Set(games.flatMap(g => [...g.stood])),
    };
  });
  const warnings = [];
  const notes = [];
  const quick = players[players.length - 1];
  const slow = players[players.length - 2];
  const blind = players.filter(p => !/^(careful|hurries)/.test(p.name));
  if (players[0].survived === count) warnings.push(`Doing nothing never loses in ${LONGEST_BLIND * share} s. Give the player a reason to act: a clock, or something to miss.`);
  for (const p of blind) if (p.score > 0 && p.score >= quick.score / 2) warnings.push(`A player who ${p.name}, without looking, scores ${p.score}; a careful one scores ${quick.score}. The game can be played blind.`);
  if (quick.seconds < 30) warnings.push(`Even a careful, quick player lasts only ${quick.seconds} s. It may be unfair: see "What makes it fair" in SYNTAX.md.`);
  if (quick.score === 0) warnings.push('A careful player never scores.');
  if (quick.survived === count && slow.survived === count) notes.push(`Careful players never lose in ${LONGEST * share} s, even slow ones. They don't tire or get flustered, so this is common; but if people find it too easy, ease the pace faster.`);
  const happened = new Set(players.flatMap(p => [...p.happened]));
  for (const line of new Set(def.rules.map(r => r.line))) if (!happened.has(line)) warnings.push(`Line ${line} never happened in any game. Either it can't, or it is too rare, or too easy to avoid: ${text.split('\n')[line - 1].trim()}`);
  const stood = new Set(players.flatMap(p => [...p.stood]));
  const unseen = [...new Set([...def.player.walk, ...def.player.climb].flat())].filter(place => !stood.has(place));
  if (unseen.length) warnings.push(`Nobody ever stood at ${unseen.join(', ')}. Can the player get there, and is there a reason to?`);
  for (const m of def.movers) if (!def.rules.some(r => (r.movers || []).includes(m.name))) warnings.push(`No rule mentions "${m.name}", so it does nothing${m.blocks ? ' but block the way' : ''}.`);
  if (!def.opening.length) notes.push('There is no OPENING, so the still picture shows nothing lit.');
  return { def, problems, players, warnings, notes };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const args = process.argv.slice(2);
  const usage = message => {
    console.error(`${message ? `${message}\n` : ''}Usage: node check-game.mjs game.lcd [game.svg] [--pictures folder] [--games 6]`);
    process.exit(2);
  };
  const flag = args.indexOf('--pictures');
  const folder = flag < 0 ? null : args.splice(flag, 2)[1];
  if (flag >= 0 && !folder) usage('--pictures needs a folder to put them in.');
  const many = args.indexOf('--games');
  const games = many < 0 ? GAMES : Number(args.splice(many, 2)[1]);
  if (!Number.isInteger(games) || games < 1 || games > 100) usage('--games needs a number from 1 to 100.');
  const [file, svg] = args;
  if (!file || args.length > 2 || args.some(a => a.startsWith('-'))) usage();
  for (const f of args) if (!existsSync(f)) usage(`There is no file ${f}.`);
  if (folder && !svg) usage('Pictures need a drawing.');
  const text = readFileSync(file, 'utf8');
  const { def, problems, players, warnings, notes } = check(text, { games });
  if (problems.length) {
    console.log(`${problems.length} problem${problems.length > 1 ? 's' : ''}:`);
    for (const { line, message } of problems) console.log(line ? `  line ${line}: ${text.split('\n')[line - 1].trim()}\n    ${message}` : `  ${message}`);
    process.exit(1);
  }
  // The drawing first: its mistakes are the ones that stop the game.
  if (svg) {
    const { checkDrawing } = await import('./check-drawing.mjs');
    if (folder) mkdirSync(folder, { recursive: true });
    const seen = await checkDrawing(text, readFileSync(svg, 'utf8'), folder && join(folder, basename(svg).replace(/\.[^.]*$/, ''))).catch(error => usage(error.message));
    console.log(seen.problems.length ? `The drawing needs changes:\n${seen.problems.map(p => `  - ${p}`).join('\n')}` : `The drawing has every shape and button the game needs, ${seen.shapes} shapes, and none overlap.`);
    if (seen.files.length) console.log(`Look at ${seen.files.join(' and ')}. Only a picture shows whether things look like what they are.`);
    console.log('');
    if (seen.problems.length) process.exitCode = 1;
  }
  console.log(`${def.title || 'Untitled'}: the rules read correctly.${svg ? '' : ` A drawing needs ${shapes(def).size} shapes or more, besides the score.`}\n`);
  console.log(`${games} games each, at most ${LONGEST} s (${LONGEST_BLIND} s for the players who don't look); middle values.\n`);
  console.log('player                  lasts  (all games)     score  round  never lost');
  for (const p of players) console.log(`${p.name.padEnd(22)} ${`${Math.round(p.seconds)} s`.padStart(6)}  ${`(${Math.round(p.seconds1)} to ${Math.round(p.seconds2)})`.padEnd(13)} ${String(p.score).padStart(7)} ${String(p.round + 1).padStart(6)}  ${p.survived} of ${games}`);
  const losses = players.filter(p => p.costs.size);
  if (losses.length) {
    console.log('\nWhat cost the lives, in all their games:');
    for (const p of losses) console.log(`  ${p.name}: ${[...p.costs].sort((a, b) => b[1] - a[1]).map(([line, n]) => `${n} from line ${line}`).join(', ')}`);
    for (const line of [...new Set(losses.flatMap(p => [...p.costs.keys()]))].sort((a, b) => a - b)) console.log(`    line ${line}: ${text.split('\n')[line - 1].trim()}`);
  }
  const [slow, quick] = players.slice(-2);
  console.log('\nHow often each rule happened, in an average game (careful slow, careful quick):');
  const often = (p, line) => (p.times.get(line) || 0).toFixed(1).padStart(6);
  for (const line of new Set(def.rules.map(r => r.line))) console.log(`  ${often(slow, line)} ${often(quick, line)}   ${text.split('\n')[line - 1].trim()}`);
  console.log(warnings.length ? `\nWarnings:\n${warnings.map(w => `  - ${w}`).join('\n')}` : '\nNo warnings.');
  if (notes.length) console.log(`\nNotes:\n${notes.map(n => `  - ${n}`).join('\n')}`);
  console.log('\nThis cannot tell whether the game is fun. Someone has to play it.');
}
