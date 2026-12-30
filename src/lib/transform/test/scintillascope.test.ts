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
  autoplay: 'usual' | 'always';
  rows: number;
  oscillators: {
    name: string;
    row?: number;
    ring?: number;
    speed: number;
    start: number;
    centre?: number[];
  }[];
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
    sample(image: Image, def: Pick<Definition, 'oscillators' | 'rows'>): Record<string, Uint8Array>;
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
const { POINTS, sample, pack, unpack, Painting } = Scintillascope;
const sampleRing = (image: Image, place: { ring: number; centre: number[] }) =>
  sample(image, { rows: 0, oscillators: [{ name: 'a', speed: 1, start: 0, ...place }] }).a;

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
const ROWS = `---
swatch: Images/a, b.png, 3 rows
---
OSCILLATORS
a  row 3  speed 1
b  ring 50  speed 2  start 90
BRUSHES
disc
  at a, b
  size 0.1
  colour a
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

  it('reads who a painting starts by itself for', () => {
    expect(parse(BLOCK).def.autoplay).toBe('usual');
    const always = BLOCK.replace('---\nOSC', 'autoplay: always\n---\nOSC');
    expect(messages(always)).toEqual([]);
    expect(parse(always).def.autoplay).toBe('always');
    expect(messages(always.replace('always', 'yes'))[0]).toMatch(/"autoplay" is usual or always/);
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

  it('reads rows, and how many the swatch has', () => {
    const { def, problems } = parse(ROWS);
    expect(problems).toEqual([]);
    expect(def).toMatchObject({ swatch: 'Images/a, b.png', rows: 3 });
    expect(def.oscillators).toEqual([
      { name: 'a', row: 3, speed: 1, start: 0 },
      { name: 'b', ring: 50, speed: 2, start: 90, centre: [256, 256] },
    ]);
  });

  it('explains mistakes with rows', () => {
    const cases: [string, string, RegExp][] = [
      [', 3 rows', '', /^5: The swatch needs its number of rows, .* can't read row 3/],
      ['row 3', 'row 4', /^5: The swatch has 3 rows, so oscillator a can't read row 4/],
      ['row 3', 'row 0', /^5: Rows are counted from 1/],
      ['row 3', 'row 1.5', /^5: Rows are counted from 1/],
      ['row 3', 'row 3 ring 9', /^5: Oscillator a reads a row, so it can't have a ring/],
      ['row 3', 'row 3 centre 9 9', /^5: Oscillator a reads a row, so it can't have a centre/],
      ['3 rows', '0 rows', /^2: A swatch has at least 1 row/],
    ];
    for (const [from, to, message] of cases) {
      expect(ROWS).toContain(from);
      expect(messages(ROWS.replace(from, to)).join('\n')).toMatch(new RegExp(message, 'm'));
    }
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
      ['ring 100', 'ring -3', /^5: Oscillator a's ring is a distance/],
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

  it('reads black where a ring runs off the swatch', () => {
    const ring = sampleRing(quarters(512), { ring: 100, centre: [512, 256] });
    const at = (turn: number) => [...ring.slice(turn * POINTS * 3, turn * POINTS * 3 + 3)];
    expect([0.125, 0.375, 0.625, 0.875].map(at)).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [0, 255, 0],
      [255, 0, 0],
    ]);
    // Touching the edge isn't off it.
    const edge = sampleRing(quarters(512), { ring: 256, centre: [256, 256] });
    expect([...edge.slice((POINTS / 4) * 3, (POINTS / 4) * 3 + 3)]).not.toEqual([0, 0, 0]);
  });

  it('puts the background behind what an eraser rubs out', () => {
    const { def, problems } = parse(
      `${HEAD}BRUSHES\ndisc\n  at 0.5, 0.5\n  size 0.2\n  opacity 0.4\n  blend erase`
    );
    expect(problems).toEqual([]);
    const calls: unknown[][] = [];
    const context: Record<string, unknown> = {
      beginPath: () => undefined,
      arc: (...args: number[]) => calls.push(args.slice(0, 3)),
      fill: () => calls.push([context.globalCompositeOperation, context.globalAlpha]),
      fillRect: (...args: number[]) =>
        calls.push([
          context.globalCompositeOperation,
          context.globalAlpha,
          context.fillStyle,
          ...args,
        ]),
    };
    new Painting(def, {}).paint(context, 100, 200, 1);
    expect(calls).toEqual([
      [50, 100, 10],
      ['destination-out', 0.4],
      ['destination-over', 1, '#000000', 38, 88, 25, 25],
    ]);
  });

  it('reads a row through its middle, left to right, whatever the swatch’s size', () => {
    // Red counts the columns, green the rows, and only the middle line of a row has blue.
    for (const [width, high] of [
      [1024, 3],
      [2048, 5],
    ]) {
      const data = new Uint8ClampedArray(width * high * 4 * 4);
      for (let y = 0; y < high * 4; y++)
        for (let x = 0; x < width; x++)
          data.set(
            [(x / width) * 256, Math.floor(y / high), y % high === (high - 1) / 2 ? 255 : 0, 255],
            (y * width + x) * 4
          );
      const oscillators = [1, 4].map(row => ({ name: 'ab'[+(row > 1)], row, speed: 1, start: 0 }));
      const read = sample({ width, height: high * 4, data }, { rows: 4, oscillators });
      expect(read.a).toHaveLength(POINTS * 3);
      expect([...read.a.slice(0, 3)]).toEqual([0, 0, 255]);
      expect([...read.b.slice(-3)]).toEqual([255, 3, 255]);
      expect([...read.b.slice((POINTS / 2) * 3, (POINTS / 2) * 3 + 3)]).toEqual([128, 3, 255]);
    }
  });

  it('moves oscillators by speed, start and turn, and applies scale, flip and plus', () => {
    const { def } = parse(BLOCK);
    const image = quarters(512);
    const rings = sample(image, def);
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
      'Line 5: Oscillator a needs a row or a ring, and a speed.'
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
  const { blockFrom, pictureSize } = (await import(/* @vite-ignore */ tool)) as {
    blockFrom(
      project: object,
      title: string,
      swatch: string,
      sizeOf?: (sheet: string) => number[] | null
    ): { block: string; left: string[] };
    pictureSize(data: Uint8Array): number[] | null;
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
  // Frame 128 of 256 is halfway through the sheet's 24, whose size can't be found.
  const eraser = {
    ...sprite,
    title: 'Br.3.sprite',
    sprite_sheet: 'sprites/lost.png',
    rows: p(4),
    frame: p(128),
    opacity: p(1, 1, 1, 0.5, true),
    xoffset: p(128),
    yoffset: p(100),
    blend_mode: 'destination-out',
  };
  const { block, left } = blockFrom(
    { oscillators: [osc(255), osc(200)], brushes: [disc, sprite, eraser] },
    'Old',
    'Images/a.jpg',
    sheet => (sheet === 'sprites/birds.png' ? [1024, 512] : null)
  );
  expect(left).toEqual([
    'Br.1: radius followed the sound, and now stays still',
    "Br.3.sprite: its size is a guess, because sprites/lost.png wasn't found",
    'Br.3.sprite: its offset, which "pivot" does now',
    'Br.3.sprite: opacity was inverted, which the original always painted solid',
  ]);
  // Speed 1 went round in 4 pi squared seconds, at 30 marks a second, on grey.
  expect(block).toContain('turn: 39.48s\nmarks: 30\nstill: 40s\nbackground: #808080');
  expect(block).toContain('sheet    Images/birds.png, 6 x 5\n  frame    b\n  at       b, a');
  // As wide as the whole sheet, times its scale.
  expect(block).toContain('size     a x 0.54, a x 0.27\n  opacity  1');
  expect(block).toContain(
    'frame    13\n  at       b, a\n  size     a x 0.27\n  opacity  1\n  blend    erase'
  );
  expect(pictureSize(readFileSync('extensions/scintillascope/swatch-rows.png'))).toEqual([
    1024, 384,
  ]);
  expect(messages(block)).toEqual([]);
  expect(block).toContain('b   ring 170   speed 0.3   centre 200 255');
  expect(block).toContain('at       a, flip b.green');
  expect(block).toContain('colour   1, 0, a.blue x 0.5');
  expect(block).toContain('blend    lighter');
});

it('comes with the swatch its builder draws', async () => {
  const { inflateSync } = await import('node:zlib');
  const tool = pathToFileURL(resolve('extensions/scintillascope/make-swatch.mjs')).href;
  const { ROWS: rows, lines } = (await import(/* @vite-ignore */ tool)) as {
    ROWS: object[];
    lines(): Uint8Array;
  };
  const png = readFileSync('extensions/scintillascope/swatch-rows.png');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1024, 384]);
  expect(rows).toHaveLength(24);
  const from = png.indexOf('IDAT');
  const data = inflateSync(png.subarray(from + 4, from + 4 + png.readUInt32BE(from - 4)));
  expect(Buffer.compare(data, Buffer.from(lines()))).toBe(0);
});
