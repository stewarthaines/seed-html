// @vitest-environment jsdom
/**
 * make-drawing.mjs, the lcd extension's tool for a first drawing: a kit of a few
 * pictures makes every shape a game needs, and a bad kit is explained.
 */
import { resolve } from 'path';
import { pathToFileURL } from 'url';
import { describe, expect, it } from 'vitest';
import {
  compare,
  load,
  parse,
  shapes,
  read,
  readKit,
  source,
  type Definition,
  type Kit,
} from './fixtures/lcd/lcd-support';

interface Tool {
  starter(def: Definition): Kit;
  drawingFrom(def: Definition, kit: Kit): { problems: string[]; svg: string };
}
const tool = pathToFileURL(resolve('extensions/lcd/make-drawing.mjs')).href;
const { starter, drawingFrom } = (await import(/* @vite-ignore */ tool)) as Tool;

const svgOf = (text: string) =>
  new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
const layer = (svg: Element, name: string) => svg.querySelector(`:scope > [id="${name}"]`)!;

/** Where each shape ends up, which way it faces, and its outline. */
function placed(text: string) {
  const svg = svgOf(text);
  const numbers = (el: Element) =>
    (el.getAttribute('transform') ?? '').match(/-?[\d.]+/g)!.map(Number);
  const out: Record<string, [string, number, number, boolean]> = {};
  for (const el of layer(svg, 'lcd').children) {
    const to = el.getAttribute('xlink:href')?.slice(1);
    const outline = (to ? svg.querySelector(`[id="${to}"]`)! : el).querySelector('path, circle')!;
    const [ox, oy] = to ? numbers(svg.querySelector(`[id="${to}"]`)!) : [0, 0];
    const at = numbers(el);
    // translate(x y), matrix(-1 0 0 1 x y) or translate(x y) scale(-1 1) translate(-ox -oy)
    const flip = at.includes(-1) && /matrix|scale/.test(el.getAttribute('transform')!);
    const back = /scale/.test(el.getAttribute('transform')!);
    const [x, y] = /matrix/.test(el.getAttribute('transform')!) ? at.slice(4) : at;
    out[el.id] = [
      outline.getAttribute('d') ?? 'circle',
      Math.round((back ? x : flip ? x - ox : x + ox) * 10) / 10,
      Math.round((back ? y : y + oy) * 10) / 10,
      flip,
    ];
  }
  return out;
}

describe('make-drawing', () => {
  it('draws Peak Load from a kit as it was drawn before', () => {
    const { problems, svg } = drawingFrom(load('peak-load'), readKit('peak-load'));
    expect(problems).toEqual([]);
    const [made, was] = [placed(svg), placed(source('peak-load.svg'))];
    expect(Object.keys(made)).toHaveLength(148);
    // The suns are circles in one and paths in the other.
    for (const list of [made, was])
      for (const name of Object.keys(list)) if (name.startsWith('sun-')) list[name][0] = 'circle';
    expect(made).toEqual(was);
  });

  it('has every shape and button each game asks for', () => {
    for (const name of ['windfall', 'three-plates', 'bees', 'kitchen', 'signals', 'porter']) {
      const def = load(name);
      const kit = starter(def);
      // Any picture at any place: what matters here is that the form is complete.
      for (const key of Object.keys(kit.places)) kit.places[key] = [100, 100];
      for (const key of Object.keys(kit.pictures)) kit.pictures[key] = 'M0 0 h9 v9 Z';
      const { problems, svg } = drawingFrom(def, kit);
      expect([name, problems]).toEqual([name, []]);
      const shapes = [...layer(svgOf(svg), 'lcd').children].map(el => el.id);
      const { missing, unused } = compare(def, shapes);
      expect([name, missing, unused]).toEqual([name, [], []]);
      for (const button of ['left', 'right', 'start', 'sound'])
        expect(
          svgOf(svg).querySelector(`[id="press-${button}"]`),
          `${name} ${button}`
        ).not.toBeNull();
      expect(Boolean(svgOf(svg).querySelector('[id="press-jump"]')), name).toBe(
        /^jump$/m.test(read(name))
      );
    }
  });

  it('spaces out places, and prefers the closest picture and offset', () => {
    const kit = readKit('windfall');
    kit.pictures['picker-a2'] = 'M0 0 h5 v5 Z';
    kit.offsets['picker-a2'] = [7, 0];
    const made = placed(drawingFrom(load('windfall'), kit).svg);
    expect(made['picker-a2']).toEqual(['M0 0 h5 v5 Z', 342, 758, false]);
    expect(made['picker-a1'][1]).toBe(150);
  });

  it.each([
    ['a picture left empty', (k: Kit) => (k.pictures.apple = ''), /"pictures" needs: apple/],
    ['a place left out', (k: Kit) => (k.places.a3 = null), /"places" needs .* a3/],
    [
      'markup for a path',
      (k: Kit) => (k.pictures.apple = '<circle r="9"/>'),
      /apple" isn't an SVG path/,
    ],
    [
      'a name the game lacks',
      (k: Kit) => (k.pictures.pear = 'M0 0 h9 Z'),
      /no use for the picture "pear"\. It has picker, apple/,
    ],
    ['a place the game lacks', (k: Kit) => (k.places.z9 = [1, 1]), /no place called "z9"/],
    ['a bad offset', (k: Kit) => (k.offsets.apple = [1]), /offset for "apple" needs \[x, y\]/],
    ['an unknown key', (k: Kit) => (k.colour = 'red'), /no use for "colour"/],
  ])('explains %s', (_, change, expected) => {
    const kit = readKit('windfall');
    change(kit);
    const { problems, svg } = drawingFrom(load('windfall'), kit);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(expected);
    expect(svg).toBeUndefined();
  });

  it('takes a general picture that closer ones have made unneeded', () => {
    const kit = readKit('windfall');
    for (const row of 'stuva') kit.pictures[`apple-${row}`] = kit.pictures.apple;
    expect(drawingFrom(load('windfall'), kit).problems).toEqual([]);
  });

  it('says how to have several pictures shown in turn', () => {
    const kit = readKit('windfall');
    Object.assign(kit.pictures, { 'splat-1': 'M0 0 h9 v9 Z', 'splat-2': 'M0 0 h9 v9 Z' });
    const { problems } = drawingFrom(load('windfall'), kit);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/"splat-1", "splat-2".*"show splat in turn"/);
  });

  it('asks for what is shown where a mover meets a climbing player', () => {
    const { def } = parse(
      '---\nmisses: 3\npace: 700ms\n---\nPLAYER worker\nwalk a0-a1, b0-b1\nclimb a1 l1 b1\nstart a0\nMOVERS\ndrip d1 l1 a1 chance 40%\nRULES\ndrip meets worker   miss, show splash here for 1s\nworker reaches b0   score 1, go to start'
    );
    expect([...shapes(def)]).toContain('splash-l1');
    expect(starter(def).shapes).toMatchObject({ splash: 'l1 a1' });
  });
});
