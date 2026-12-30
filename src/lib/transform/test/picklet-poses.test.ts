/**
 * Tests for the arithmetic behind the Picklets editor: places, poses and pins
 * (extensions/picklets/picklet-poses.js).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';

type At = { x: number; y: number; turn: number };
type Point = { x: number; y: number };
type Layer = { image: string; on?: string; through?: unknown[]; end?: unknown };
type Notation = {
  read: (source: string) => { layer?: Layer }[];
  write: (layer: Layer) => string;
};
type Poses = {
  list: (layer: Layer) => At[];
  put: (layer: Layer, places: At[]) => void;
  count: (layers: Layer[]) => number;
  spread: (layer: Layer, many: number) => At[];
  add: (places: At[], i: number) => At[];
  out: (frame: At, point: Point) => Point;
  into: (frame: At, point: Point) => Point;
  frame: (at: At, pivot: Point, on?: At) => At;
  carry: (at: At, pivot: Point, from: At, to: At) => At;
  repin: (at: At, pivot: Point, next: Point) => At;
  NOWHERE: At;
};

const file = (name: string) => readFileSync(`extensions/picklets/${name}`, 'utf8');
const [notation, poses] = new Function(
  `${file('picklet-notation.js')}\n${file('picklet-poses.js')}\nreturn [pickletNotation, pickletPoses];`
)() as [Notation, Poses];

const layer = (line: string) => notation.read(line)[0].layer!;
const at = (x: number, y: number, turn = 0) => ({ x, y, turn });

function near(a: Point, b: Point) {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
}

describe('places and poses', () => {
  it.each([
    'a 1,2',
    'a 1,2 > 3,4 turn 9',
    'a 1,2 turn 5 > 1,2 turn 0 > 1,2 turn 5',
    'a 1,2 > 1,2 > 1,2',
  ])('puts back what it listed: %s', line => {
    const one = layer(line);
    poses.put(one, poses.list(one));
    expect(notation.write(one)).toBe(line);
  });

  it('makes a layer still when its start and end are the same', () => {
    const one = layer('a 1,2 > 3,4');
    poses.put(one, [at(5, 5), at(5, 5)]);
    expect(notation.write(one)).toBe('a 5,5');
  });

  it('counts poses only where a layer has its own', () => {
    expect(poses.count([layer('a 1,2'), layer('b 1,2 > 3,4')])).toBe(0);
    expect(poses.count([layer('a 0,0 > 1,1 > 2,2'), layer('b 1,2 > 3,4')])).toBe(3);
    // Three poses and four fall together on a strip of seven.
    expect(poses.count([layer('a 0,0 > 1,1 > 2,2'), layer('b 0,0 > 1,1 > 2,2 > 3,3')])).toBe(7);
  });

  it('adds a pose halfway to the next, or the last again', () => {
    const places = [at(0, 0), at(10, 20, 90)];
    expect(poses.add(places, 0)).toEqual([at(0, 0), at(5, 10, 45), at(10, 20, 90)]);
    expect(poses.add(places, 1)).toEqual([at(0, 0), at(10, 20, 90), at(10, 20, 90)]);
  });

  it('spreads a start and an end without changing the way between them', () => {
    expect(poses.spread(layer('a 0,0 > 8,4 turn 90'), 5)[1]).toEqual(at(2, 1, 22.5));
  });
});

describe('pins', () => {
  const torso = poses.frame(at(100, 200, 40), { x: 30, y: 60 });
  const pin = { x: 5, y: 7 };

  it('goes in and out of a turned picture', () => {
    near(poses.into(torso, poses.out(torso, { x: 12, y: 34 })), { x: 12, y: 34 });
    // The pin stays put, however far the picture is turned about it.
    near(poses.out(torso, { x: 30, y: 60 }), { x: 130, y: 260 });
  });

  it('keeps a picture where it is when it is pinned to another and let go', () => {
    const loose = at(140, 230, 15);
    const pinned = poses.carry(loose, pin, poses.NOWHERE, torso);
    const [before, after] = [poses.frame(loose, pin), poses.frame(pinned, pin, torso)];
    near(before, after);
    expect(after.turn).toBeCloseTo(before.turn, 6);
    near(poses.carry(pinned, pin, torso, poses.NOWHERE), loose);
  });

  it('keeps a turned picture where it is when its pin moves', () => {
    const next = { x: 50, y: -8 };
    const moved = poses.repin(at(20, 30, 70), pin, next);
    near(poses.frame(moved, next), poses.frame(at(20, 30, 70), pin));
  });
});
