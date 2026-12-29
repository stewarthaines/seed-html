/**
 * The lcd engine against Peak Load as it was first written by hand
 * (fixtures/lcd/peak-load-by-hand.js.txt): the same luck and presses must light the
 * same shapes, and give the same score, speed, message and sounds, every frame.
 */
import { expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { FIXTURES, Game, load, randoms } from './fixtures/lcd/lcd-support';

interface ByHand {
  state: string;
  score: number;
  round: number;
  stepMs: number;
  worker: { air: number; ladder: number | null; floor: number; col: number };
  drips: Map<number, unknown>;
  facing(): unknown;
  press(action: string): void;
  update(ms: number): void;
  segments(): Set<string>;
  takeSounds(): string[];
}
(0, eval)(readFileSync(`${FIXTURES}/peak-load-by-hand.js.txt`, 'utf8'));
const { PeakLoad } = globalThis as unknown as {
  PeakLoad: { Game: new (random: () => number) => ByHand };
};

const ROW = 'abcd';
/** The hand-written game's shape ids, as the names in the drawing. */
function nameOf(id: string) {
  const [kind, a, b] = id.split('-');
  const next = Number(a) + 1;
  const names: Record<string, string> = {
    k: `worker-${ROW[Number(a)]}${b}`,
    j: `worker-${ROW[Number(a)]}${b}-jump`,
    l: `worker-l${next}`,
    c: `${a === '3' ? 'drone' : 'robot'}-${ROW[Number(a)]}${b}`,
    d: `drip-${'uvc'[Number(b)]}${a}`,
    s: `sun-${next}`,
    r: `rack-${next}`,
    beam: `city-${next}`,
    cell: `cell-${next}`,
    miss: `miss-${next}`,
    fit: 'fitting',
    gas: 'gas',
  };
  return names[kind];
}
const SOUND: Record<string, string> = {
  fit: 'done',
  lit: 'win',
  gas: 'miss',
  horn: 'warn',
  clear: 'score',
};
const SAID: Record<string, string> = {
  ready: 'Press Start',
  play: '',
  miss: 'Mind out!',
  fit: 'Charging up',
  lit: 'The city is lit!',
  gas: 'The gas plant is running',
  over: 'Blackout. Press Start',
};

type Player = (game: ByHand, pick: () => number, dt: number) => string | null;
const mash: Player = (_game, pick) =>
  pick() < 0.12 ? ['left', 'right', 'up', 'down', 'jump', 'jump'][Math.floor(pick() * 6)] : null;
/** Heads for the battery bank and jumps what is in front. */
function careful(): Player {
  let wait = 0;
  return (game, _pick, dt) => {
    wait -= dt;
    if (game.state !== 'play' || wait > 0) return null;
    const k = game.worker;
    if (k.air) return null;
    wait = 90;
    if (k.ladder !== null) return 'up';
    if (game.facing()) return 'jump';
    const goal = [7, 0, 7, 0][k.floor];
    if (k.col === goal) return 'up';
    const to = k.col + Math.sign(goal - k.col);
    if (k.floor === 2 && game.drips.has(to)) return null;
    return to > k.col ? 'right' : 'left';
  };
}

const shown = (names: Iterable<string>) => [...names].sort().join(' ');
/** The first frame on which the two differ, or null. */
function firstDifference(seed: number, choose: Player, minutes: number, states: Set<string>) {
  const old = new PeakLoad.Game(randoms(seed));
  const now = new Game(load('peak-load'), { random: randoms(seed), turns: { city: 4 } });
  const pick = randoms(seed + 1000);
  const press = (action: string) => {
    old.press(action);
    now.press(action);
  };
  press('start');
  for (let ms = 0, frame = 0; ms < minutes * 60000; frame++) {
    const dt = 10 + Math.floor(pick() * 25);
    ms += dt;
    const action = choose(old, pick, dt);
    if (action) press(action);
    old.update(dt);
    now.update(dt);
    const was = {
      lit: shown([...old.segments()].filter(s => s !== 's-7' && !s.startsWith('n-')).map(nameOf)),
      score: old.score,
      message: SAID[old.state],
      sounds: shown(old.takeSounds().map(s => SOUND[s] || s)),
      // Paused, nothing steps, and the old game has already counted the next round.
      stepMs: old.state === 'play' ? old.stepMs : 0,
    };
    const is = {
      lit: shown([...now.segments()].filter(s => !s.startsWith('score-'))),
      score: now.score,
      message: now.message,
      sounds: shown(now.takeSounds()),
      stepMs: old.state === 'play' ? now.stepMs : 0,
    };
    if (JSON.stringify(is) !== JSON.stringify(was)) return { seed, frame, was, is };
    states.add(old.state);
    if (old.state === 'over') press('start');
  }
  return null;
}

it('plays Peak Load as the hand-written game does, frame by frame', () => {
  const states = new Set<string>();
  for (const seed of [1, 2, 3]) expect(firstDifference(seed, mash, 2, states)).toBeNull();
  for (const seed of [21, 22]) expect(firstDifference(seed, careful(), 6, states)).toBeNull();
  // Waiting at a safe place is the only way to see every sunset missed.
  expect(firstDifference(41, () => null, 10, states)).toBeNull();
  expect([...states].sort()).toEqual(['fit', 'gas', 'lit', 'miss', 'over', 'play']);
}, 30000);
