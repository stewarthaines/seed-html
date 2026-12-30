// @vitest-environment jsdom
/**
 * The scintillascope extension: its notation, the marks the engine works out,
 * the mistakes the transform lists, and blocks made from original projects.
 * Painting itself needs a real canvas, which jsdom has not got.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { pathToFileURL } from 'url';
import { describe, expect, it } from 'vitest';

type Value = number | { from: string; channel: number; flip: boolean; times: number; plus: number };
interface Definition {
  title: string;
  background: string;
  turn: number;
  marks: number;
  still: number;
  oscillators: { name: string; ring: number; speed: number; start: number; centre: number[] }[];
  brushes: {
    at: Value[];
    size: Value;
    colour: Value[];
    opacity: Value;
    blend: string;
    sheet?: string;
    grid?: number[];
  }[];
}
interface Mark {
  x: number;
  y: number;
  size: number | number[];
  colour: number[];
  opacity: number;
  blend: string;
  frame?: number;
  angle?: number;
  pivot?: number[];
}
interface Image {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
interface Globals {
  ScintillascopeParse: {
    parse(text: string): { def: Definition; problems: { line: number | null; message: string }[] };
  };
  Scintillascope: {
    POINTS: number;
    sampleRing(image: Image, oscillator: { ring: number; centre: number[] }): Uint8Array;
    pack(bytes: Uint8Array): string;
    unpack(text: string): Uint8Array;
    Painting: new (
      def: Definition,
      rings: Record<string, Uint8Array>,
      sheets?: Record<string, { naturalWidth: number; naturalHeight: number }>
    ) => {
      marks(step: number): Mark[];
      paint(context: object, width: number, height: number, steps: number): void;
    };
  };
}

const source = (file: string) => readFileSync(`extensions/scintillascope/${file}`, 'utf8');
for (const file of ['parse.js', 'engine.js']) (0, eval)(source(file));
const { ScintillascopeParse, Scintillascope } = globalThis as unknown as Globals;
const { parse } = ScintillascopeParse;
const { POINTS, sampleRing, pack, unpack, Painting } = Scintillascope;

const HEAD = '---\nswatch: Images/a.png\n---\n';
const BLOCK = `${HEAD}OSCILLATORS
a  ring 100  speed 1
b  ring 50  speed -0.5  start 90  centre 200 300
BRUSHES
disc
  at a, flip b.green   # a comment
  size a x 0.5 + 0.1
  colour b x 0.5
`;
const SPRITE = `${HEAD}OSCILLATORS
a  ring 100  speed 1
BRUSHES
sprite
  sheet Images/b, c.png, 4 x 3
  frame a
  at 0.5, 0.25
  size 0.2
  angle a.green x 0.5
`;
const messages = (text: string) => parse(text).problems.map(p => `${p.line ?? '-'}: ${p.message}`);

describe('the notation', () => {
  it('reads settings, oscillators and discs', () => {
    const { def, problems } = parse(BLOCK);
    expect(problems).toEqual([]);
    expect(def).toMatchObject({ background: '#000000', turn: 60, marks: 6, still: 200 });
    expect(def.oscillators).toEqual([
      { name: 'a', ring: 100, speed: 1, start: 0, centre: [256, 256] },
      { name: 'b', ring: 50, speed: -0.5, start: 90, centre: [200, 300] },
    ]);
    const [disc] = def.brushes;
    expect(disc.at[1]).toEqual({ from: 'b', channel: 1, flip: true, times: 1, plus: 0 });
    expect(disc.size).toEqual({ from: 'a', channel: 0, flip: false, times: 0.5, plus: 0.1 });
    expect(disc.colour.map(v => (v as { channel: number }).channel)).toEqual([0, 1, 2]);
    expect(disc.opacity).toBe(1);
  });

  it('keeps a background colour, which begins with the comment sign', () => {
    const { def, problems } = parse(BLOCK.replace('---\nOSC', 'background: #102030\n---\nOSC'));
    expect(problems).toEqual([]);
    expect(def.background).toBe('#102030');
  });

  it('reads sprites', () => {
    const { def, problems } = parse(SPRITE);
    expect(problems).toEqual([]);
    expect(def.brushes[0]).toMatchObject({
      kind: 'sprite',
      sheet: 'Images/b, c.png',
      grid: [4, 3],
      size: [0.2],
      pivot: [0.5, 0.5],
      opacity: 1,
    });
    const whole = parse(SPRITE.replace(', 4 x 3', '').replace('size 0.2', 'size 0.2, a')).def;
    expect(whole.brushes[0]).toMatchObject({ sheet: 'Images/b, c.png', grid: [1, 1] });
    expect(whole.brushes[0].size).toHaveLength(2);
  });

  it('explains a sprite’s mistakes', () => {
    const cases: [string, string, RegExp][] = [
      ['4 x 3', '0 x 3', /^8: "sheet" needs a picture, and how many frames/],
      ['  sheet Images/b, c.png, 4 x 3\n', '', /^7: This sprite needs sheet/],
      ['frame a', 'frame 13', /^7: This sprite's sheet has frames 1 to 12/],
      ['frame a', 'frame 0', /^7: This sprite's sheet has frames 1 to 12/],
      ['frame a', 'colour a', /^9: "colour a" doesn't belong here. A sprite has/],
      ['angle a.green x 0.5', 'pivot 0.5', /^12: "pivot" needs 2 values/],
    ];
    for (const [from, to, message] of cases) {
      expect(SPRITE).toContain(from);
      expect(messages(SPRITE.replace(from, to)).join('\n')).toMatch(new RegExp(message, 'm'));
    }
    expect(messages(BLOCK.replace('colour b x 0.5', 'colour b\n  frame 1'))).toEqual([
      expect.stringMatching(/^12: "frame 1" doesn't belong here. A disc has/),
    ]);
  });

  it('explains every mistake, with its line', () => {
    expect(messages('')).toEqual([
      expect.stringContaining('need a swatch'),
      expect.stringContaining('no brushes'),
    ]);
    const cases: [string, string, RegExp][] = [
      ['ring 100', 'ring 300', /^5: Oscillator a's ring goes off/],
      ['ring 100', 'wing 100', /^5: "wing" isn't something/],
      ['b  ring', 'a  ring', /^6: Two oscillators are called a/],
      ['b  ring', 'x  ring', /^6: An oscillator's name/],
      ['at a, flip b.green', 'at a', /^9: "at" needs 2 values/],
      ['at a, flip b.green', 'at a, c', /^9: There is no oscillator c/],
      ['size a x 0.5 + 0.1', 'size big', /^10: "big" isn't a value/],
      ['  size a x 0.5 + 0.1\n', '', /^8: This disc needs size/],
      ['disc', 'blob', /^8: "blob" doesn't belong here/],
      ['colour b x 0.5', 'colour b\n  blend toString', /^12: "toString" isn't a blend/],
      ['swatch: Images/a.png', 'swatch: a.png\nturn: 0s', /^3: "turn" is a time/],
      ['swatch: Images/a.png', 'swatch: a.png\nmarks: 61', /^3: "marks" is a number up to 60/],
    ];
    for (const [from, to, message] of cases) {
      expect(BLOCK).toContain(from);
      expect(messages(BLOCK.replace(from, to)).join('\n')).toMatch(new RegExp(message, 'm'));
    }
  });
});

describe('the engine', () => {
  /** A swatch whose quarters, clockwise from the top, are red, green, blue and white. */
  const quarters = (size: number): Image => {
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const [right, low] = [x >= size / 2, y >= size / 2];
        const c = right ? (low ? [0, 255, 0] : [255, 0, 0]) : low ? [0, 0, 255] : [255, 255, 255];
        data.set([...c, 255], (y * size + x) * 4);
      }
    return { width: size, height: size, data };
  };

  it('reads a ring clockwise from the top, whatever the swatch’s size', () => {
    for (const size of [64, 512]) {
      const ring = sampleRing(quarters(size), { ring: 100, centre: [256, 256] });
      const at = (turn: number) => [...ring.slice(turn * POINTS * 3, turn * POINTS * 3 + 3)];
      expect([0.125, 0.375, 0.625, 0.875].map(at)).toEqual([
        [255, 0, 0],
        [0, 255, 0],
        [0, 0, 255],
        [255, 255, 255],
      ]);
      expect(unpack(pack(ring))).toEqual(ring);
    }
  });

  it('moves oscillators by speed, start and turn, and applies scale, flip and plus', () => {
    const { def } = parse(BLOCK);
    const image = quarters(512);
    const rings = Object.fromEntries(def.oscillators.map(o => [o.name, sampleRing(image, o)]));
    rings.b = sampleRing(image, { ring: 50, centre: [256, 256] });
    const painting = new Painting(def, rings);
    // An eighth of a turn in: a is on red; b, going back from 90 degrees, too.
    const [mark] = painting.marks((def.turn * def.marks) / 8);
    expect(mark).toMatchObject({ x: 1, y: 1, colour: [128, 0, 0], opacity: 1 });
    expect(mark.size).toBeCloseTo(0.6);
    // Three eighths in: a is on green, so its red is none.
    expect(painting.marks((def.turn * def.marks * 3) / 8)[0]).toMatchObject({ x: 0, size: 0.1 });
    expect(painting.marks(def.turn * def.marks * 2 + 45)).toEqual(painting.marks(45));
  });
});

describe('sprites', () => {
  /** Every point of the ring reads the same red and green. */
  const even = (red: number, green: number) =>
    Uint8Array.from({ length: POINTS * 3 }, (_, i) => [red, green, 0][i % 3]);
  const mark = (text: string, red: number, green = 0) =>
    new Painting(parse(text).def, { a: even(red, green) }).marks(0)[0];

  it('runs an oscillator over every frame, and counts a plain number from 1', () => {
    expect([0, 21, 22, 128, 255].map(red => mark(SPRITE, red).frame)).toEqual([0, 0, 1, 6, 11]);
    expect(mark(SPRITE.replace('frame a', 'frame 12'), 0).frame).toBe(11);
  });

  it('draws the frame with its pivot at the place, turned about it', () => {
    const calls: [string, ...number[]][] = [];
    const record =
      (name: string) =>
      (...args: unknown[]) =>
        calls.push([name, ...args.filter((n): n is number => typeof n === 'number')]);
    const names = ['save', 'restore', 'translate', 'rotate', 'drawImage'];
    const context = Object.fromEntries(names.map(name => [name, record(name)]));
    const { def } = parse(SPRITE.replace('frame a', 'frame 7\n  pivot 0, 1'));
    const sheets = { 'Images/b, c.png': { naturalWidth: 400, naturalHeight: 600 } };
    new Painting(def, { a: even(0, 255) }, sheets).paint(context, 1000, 500, 1);
    // Frame 7 of 4 across is third along the second row; 100 by 200, so twice as tall as wide.
    expect(calls).toEqual([
      ['save'],
      ['translate', 500, 125],
      ['rotate', Math.PI],
      ['drawImage', 200, 200, 100, 200, -0, -200, 100, 200],
      ['restore'],
    ]);
  });
});

describe('the page', () => {
  const transform = new Function(
    `${source('transformScintillascope.js')}\nreturn transformDOM;`
  )() as (doc: Document, idref: string, ctx: object) => Promise<Document>;
  const listed = async (block: string, viewport: object | null) => {
    const doc = new DOMParser().parseFromString('<pre class="scintillascope"></pre>', 'text/html');
    doc.querySelector('pre')!.textContent = block;
    await transform(doc, 'x', {
      viewport,
      readManifestDataURL: () => Promise.reject(new Error('not in the manifest')),
    });
    expect(doc.querySelector('.scintillascope, pre')).toBeNull();
    return [...doc.querySelectorAll('.scintillascope-problems li')].map(li => li.textContent);
  };

  it('lists mistakes in place of the painting', async () => {
    const page = { width: 600, height: 800 };
    expect(await listed(BLOCK, null)).toEqual(['A scintillascope needs a fixed-layout book.']);
    expect(await listed(BLOCK, page)).toEqual([
      "There is no picture Images/a.png in the book, or it can't be read.",
    ]);
    expect(await listed(BLOCK.replace('speed 1', ''), page)).toContain(
      'Line 5: Oscillator a needs a ring and a speed.'
    );
  });

  it('has a sample and a guide without mistakes', () => {
    const generate = new Function(
      `${source('scintillascope-sample.js')}\nreturn generateText;`
    )() as (ctx: object, options: object) => string;
    const fenced = /^``` scintillascope\n([\s\S]*?)\n```$/m;
    expect(messages(fenced.exec(generate({}, {}))![1])).toEqual([]);
    expect(messages(fenced.exec(source('SYNTAX.md'))![1])).toEqual([]);
    const textile = generate({}, { format: 'textile' });
    expect(textile.trimEnd()).not.toContain('\n\n');
    expect(messages(textile.replace('bc(scintillascope).\n', ''))).toEqual([]);
  });
});

it('makes a block from an original project', async () => {
  const tool = pathToFileURL(resolve('extensions/scintillascope/from-project.mjs')).href;
  const { blockFrom } = (await import(/* @vite-ignore */ tool)) as {
    blockFrom(project: object, title: string, swatch: string): { block: string; left: string[] };
  };
  const p = (value: number, driver_id = -1, driver_output = 0, scale = 1, invert = false) => ({
    value,
    driver_id,
    driver_output,
    scale,
    invert,
  });
  const osc = (x: number) => ({
    x: p(x),
    y: p(255),
    radius: p(170),
    radial_velocity: p(0.30000000000000004),
  });
  const disc = {
    title: 'Br.1',
    x: p(128, 0, 1),
    y: p(128, 1, 2, 1, true),
    radius: p(128, 2, 1),
    red: p(255),
    green: p(0),
    blue: p(128, 0, 3, 0.5),
    opacity: p(1, 1, 1, 0.1),
    blend_mode: 'lighter',
  };
  const sprite = {
    title: 'Br.2.sprite',
    sprite_sheet: 'sprites/birds.png',
    x: p(128, 1, 1),
    y: p(128, 0, 1),
    angle: p(0),
    xscale: p(128, 0, 1, 0.27),
    yscale: p(128, 0, 1, 0.27),
    rows: p(5),
    columns: p(6),
    frame: p(0, 1, 1),
    opacity: p(1),
  };
  const { block, left } = blockFrom(
    { oscillators: [osc(255), osc(200)], brushes: [disc, sprite] },
    'Old',
    'Images/a.jpg'
  );
  expect(left).toEqual(['Br.1: radius followed the sound, and now stays still']);
  expect(block).toContain('sheet    Images/birds.png, 6 x 5\n  frame    b\n  at       b, a');
  expect(block).toContain('size     a x 0.27\n  opacity  1');
  expect(messages(block)).toEqual([]);
  expect(block).toContain('b   ring 170   speed 0.3   centre 200 255');
  expect(block).toContain('at       a, flip b.green');
  expect(block).toContain('colour   1, 0, a.blue x 0.5');
  expect(block).toContain('blend    lighter');
});
