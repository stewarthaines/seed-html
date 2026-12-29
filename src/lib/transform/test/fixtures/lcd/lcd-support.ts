/** Loads the lcd extension's scripts for its tests, with the types they need. */
import { readFileSync } from 'fs';

const EXTENSION = 'extensions/lcd';
export const FIXTURES = 'src/lib/transform/test/fixtures/lcd';

export interface Mover {
  i: number;
  dir: number;
}
export interface Path {
  places: string[];
  on: Mover[];
}
export interface Playing {
  state: string;
  score: number;
  misses: number;
  round: number;
  message: string;
  stepMs: number;
  player: { at: string; air: number };
  paths: Path[];
  rules: object[];
  queue: object[];
  press(action: string): void;
  update(ms: number): void;
  next(): void;
  fire(rule: object, place?: string): void;
  facing(path: Path): Mover | undefined;
  stances(place: string): string[];
  segments(): Set<string>;
  takeSounds(): string[];
}
export interface Definition {
  title: string;
  labels: Record<string, string>;
  rules: object[];
}
interface Options {
  random?: () => number;
  digits?: number;
  turns?: Record<string, number>;
}
interface Globals {
  LcdParse: {
    parse(text: string): {
      def: Definition;
      problems: { line: number | null; message: string }[];
    };
    shapes(def: Definition): Set<string>;
    compare(def: Definition, names: string[]): Record<'missing' | 'unused' | 'opening', string[]>;
  };
  LcdGame: {
    Game: new (def: Definition, options?: Options) => Playing;
    unplayable(def: Definition): string[];
  };
}

export const source = (file: string) => readFileSync(`${EXTENSION}/${file}`, 'utf8');
export const read = (name: string) => readFileSync(`${FIXTURES}/${name}.lcd`, 'utf8');

for (const file of ['parse.js', 'drawing.js', 'engine.js']) (0, eval)(source(file));
const loaded = globalThis as unknown as Globals;
export const { parse, shapes, compare } = loaded.LcdParse;
export const { Game, unplayable } = loaded.LcdGame;

/** A game's rules as a book carries them: through JSON. */
export function load(name: string): Definition {
  const { def, problems } = parse(read(name));
  if (problems.length) throw new Error(JSON.stringify(problems));
  return JSON.parse(JSON.stringify(def));
}

/** The same luck every time. */
export function randoms(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Plays on until the time is up or the game is over. */
export function run(game: Playing, seconds: number, each: (ms: number) => void = () => {}) {
  for (let ms = 0; ms < seconds * 1000 && game.state !== 'over'; ms += 20) {
    each(ms);
    game.update(20);
  }
}

/** What make-drawing.mjs draws a game from. */
export interface Kit {
  page: number[];
  places: Record<string, unknown>;
  pictures: Record<string, string | string[]>;
  offsets: Record<string, number[]>;
  [more: string]: unknown;
}
export const readKit = (name: string): Kit =>
  JSON.parse(readFileSync(`${FIXTURES}/${name}.kit.json`, 'utf8'));
