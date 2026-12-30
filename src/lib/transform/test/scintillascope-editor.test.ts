/**
 * The scintillascope editor's writer (extensions/scintillascope/write.js): each
 * change rewrites only the lines it must, and what parse.js reads back is what
 * was asked for. The editor itself needs a canvas, so it is checked in a browser.
 */
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

type Value = number | { from: string; channel: number; flip: boolean; times: number; plus: number };
interface Oscillator {
  name: string;
  row?: number;
  ring?: number;
  speed: number;
  start: number;
  centre?: number[];
}
interface Read {
  def: {
    title: string;
    turn: number;
    oscillators: Oscillator[];
    brushes: Record<string, Value & Value[] & string>[];
  };
  problems: { line: number | null; message: string }[];
  where: { kinds: string[] };
}
interface Globals {
  ScintillascopeParse: { parse(text: string): Read };
  ScintillascopeWrite: {
    setSetting(text: string, key: string, to: string): string;
    setOscillator(text: string, index: number, to: Oscillator): string;
    addOscillator(text: string, to: Oscillator): string;
    removeOscillator(text: string, index: number, instead?: string): string;
    setProperty(text: string, index: number, key: string, to: unknown): string;
    addBrush(text: string, kind: string, props: [string, unknown][]): string;
    duplicateBrush(text: string, index: number): string;
    removeBrush(text: string, index: number): string;
    moveBrush(text: string, index: number, by: number): string;
  };
}

for (const file of ['parse.js', 'write.js']) {
  (0, eval)(readFileSync(`extensions/scintillascope/${file}`, 'utf8'));
}
const { ScintillascopeParse, ScintillascopeWrite: W } = globalThis as unknown as Globals;
const { parse } = ScintillascopeParse;

// Written by hand: odd spacing, comments, an American spelling and a × sign.
const BLOCK = `# A painting
---
title:   Slow Bloom
swatch: Images/a.png   # the wheel
---

OSCILLATORS
a   ring 225   speed 0.70
  b ring 100 speed -1.1 start 90   # backwards
c   ring 85    speed 0.1   centre 200 300

BRUSHES
# the big soft one
disc
  at       a, flip b.green   # where
  size     c × 0.35
  color    c x 0.6

  opacity  0.06

sprite
  sheet    Images/birds.png, 6 x 4
  at       b, a
  size     0.2
  frame    3
# the end`;

const lines = (text: string) => text.split('\n');
/** The lines of `after` that aren't lines of BLOCK, and the other way round. */
const changes = (after: string, before = BLOCK) => ({
  added: lines(after).filter(line => !lines(before).includes(line)),
  gone: lines(before).filter(line => !lines(after).includes(line)),
});
const driven = (from: string, channel = 0, times = 1, plus = 0, flip = false) => ({
  from,
  channel,
  flip,
  times,
  plus,
});
const sound = (text: string) => {
  const { problems, where } = parse(text);
  expect(problems).toEqual([]);
  expect(where.kinds).not.toContain('bad');
  return parse(text).def;
};

describe('where parse.js says each line is', () => {
  it('names every line of a block', () => {
    const { where } = parse(BLOCK);
    expect(where.kinds).toHaveLength(lines(BLOCK).length);
    expect(where.kinds.slice(0, 8)).toEqual([
      'comment',
      'fence',
      'setting',
      'setting',
      'fence',
      'blank',
      'section',
      'oscillator',
    ]);
    expect(where.kinds).not.toContain('bad');
  });

  it('marks the line it cannot follow, and no other', () => {
    const { where } = parse(BLOCK.replace('size     0.2', 'size     banana'));
    expect(where.kinds.indexOf('bad')).toBe(lines(BLOCK).indexOf('  size     0.2'));
    expect(where.kinds.filter(kind => kind === 'bad')).toHaveLength(1);
  });

  it('does not call a block that is only unfinished unreadable', () => {
    for (const text of ['', '---\nswatch: Images/a.png\n---', 'BRUSHES\ndisc\n  at a, b']) {
      expect(parse(text).where.kinds).not.toContain('bad');
    }
    expect(parse('---\nswatch: Images/a.png').where.kinds).toContain('bad');
  });
});

describe('settings', () => {
  it('changes a setting in place, keeping its spacing and comment', () => {
    expect(changes(W.setSetting(BLOCK, 'title', 'Fast Bloom'))).toEqual({
      added: ['title:   Fast Bloom'],
      gone: ['title:   Slow Bloom'],
    });
    expect(changes(W.setSetting(BLOCK, 'swatch', 'Images/b.png'))).toEqual({
      added: ['swatch: Images/b.png   # the wheel'],
      gone: ['swatch: Images/a.png   # the wheel'],
    });
  });

  it('adds a setting the block has not got, at the end of the settings', () => {
    const after = W.setSetting(BLOCK, 'turn', '90s');
    expect(changes(after)).toEqual({ added: ['turn: 90s'], gone: [] });
    expect(lines(after)[4]).toBe('turn: 90s');
    expect(sound(after).turn).toBe(90);
  });

  it('makes the settings when there are none', () => {
    expect(W.setSetting('', 'swatch', 'Images/a.png')).toBe('---\nswatch: Images/a.png\n---');
    expect(W.setSetting('BRUSHES', 'swatch', 'Images/a.png')).toBe(
      '---\nswatch: Images/a.png\n---\nBRUSHES'
    );
  });
});

describe('oscillators', () => {
  it('rewrites only the number that changed', () => {
    const [a, b] = parse(BLOCK).def.oscillators;
    expect(W.setOscillator(BLOCK, 0, a)).toBe(BLOCK);
    expect(changes(W.setOscillator(BLOCK, 0, { ...a, ring: 200 }))).toEqual({
      added: ['a   ring 200   speed 0.70'],
      gone: ['a   ring 225   speed 0.70'],
    });
    expect(changes(W.setOscillator(BLOCK, 1, { ...b, start: 45, centre: [250, 256] }))).toEqual({
      added: ['  b ring 100 speed -1.1 start 45 centre 250 256   # backwards'],
      gone: ['  b ring 100 speed -1.1 start 90   # backwards'],
    });
  });

  it('follows a new name through every brush that reads it', () => {
    const [, b] = parse(BLOCK).def.oscillators;
    const after = W.setOscillator(BLOCK, 1, { ...b, name: 'q' });
    expect(changes(after)).toEqual({
      added: [
        '  q ring 100 speed -1.1 start 90   # backwards',
        '  at       a, flip q.green   # where',
        '  at       q, a',
      ],
      gone: [
        '  b ring 100 speed -1.1 start 90   # backwards',
        '  at       a, flip b.green   # where',
        '  at       b, a',
      ],
    });
    expect(sound(after).brushes[0].at[1]).toEqual(driven('q', 1, 1, 0, true));
  });

  it('adds one after the others, spaced as they are', () => {
    const d = { name: 'd', ring: 40, speed: 1.3, start: 0, centre: [256, 256] };
    const after = W.addOscillator(BLOCK, d);
    expect(changes(after)).toEqual({ added: ['d   ring 40   speed 1.3'], gone: [] });
    expect(lines(after)[10]).toBe('d   ring 40   speed 1.3');
    expect(sound(after).oscillators[3]).toEqual(d);
  });

  it('turns a ring into a row and back, keeping the rest of the line', () => {
    const inRows = W.setSetting(BLOCK, 'swatch', 'Images/a.png, 24 rows');
    const [, , c] = parse(inRows).def.oscillators;
    const row = W.setOscillator(inRows, 2, { name: 'c', row: 13, speed: 0.1, start: 0 });
    expect(changes(row, inRows)).toEqual({
      added: ['c   row 13    speed 0.1'],
      gone: ['c   ring 85    speed 0.1   centre 200 300'],
    });
    expect(sound(row).oscillators[2]).toEqual({ name: 'c', row: 13, speed: 0.1, start: 0 });
    expect(sound(W.setOscillator(row, 2, c)).oscillators[2]).toEqual(c);
    const added = W.addOscillator(inRows, { name: 'd', row: 2, speed: 1.3, start: 30 });
    expect(changes(added, inRows).added).toEqual(['d   row 2   speed 1.3   start 30']);
    sound(added);
  });

  it('starts the section when there is none, before the brushes', () => {
    const d = { name: 'a', ring: 40, speed: 1.3, start: 30, centre: [256, 256] };
    expect(W.addOscillator('', d)).toBe('OSCILLATORS\na   ring 40   speed 1.3   start 30');
    expect(W.addOscillator('---\nswatch: x.png\n---\nBRUSHES\ndisc', d)).toBe(
      '---\nswatch: x.png\n---\nOSCILLATORS\na   ring 40   speed 1.3   start 30\n\nBRUSHES\ndisc'
    );
  });

  it('removes one, and what read it reads another or becomes a number', () => {
    const another = W.removeOscillator(BLOCK, 2, 'a');
    expect(changes(another)).toEqual({
      added: ['  size     a × 0.35', '  color    a x 0.6'],
      gone: [
        'c   ring 85    speed 0.1   centre 200 300',
        '  size     c × 0.35',
        '  color    c x 0.6',
      ],
    });
    sound(another);
    const fixed = W.removeOscillator(BLOCK, 2);
    expect(changes(fixed).added).toEqual(['  size     0.175', '  color    0.3']);
    expect(sound(fixed).brushes[0].colour).toEqual([0.3, 0.3, 0.3]);
  });
});

describe('brush properties', () => {
  it('writes every value of the notation as parse.js reads it', () => {
    const values: Value[] = [
      0,
      0.125,
      driven('a'),
      driven('b', 1),
      driven('c', 2, 0.5),
      driven('a', 0, 0.5, 0.2),
      driven('b', 1, 1, 0.25, true),
    ];
    for (const value of values) {
      const after = W.setProperty(BLOCK, 0, 'size', value);
      expect(sound(after).brushes[0].size).toEqual(value);
      expect(changes(after).gone).toEqual(['  size     c × 0.35']);
      expect(changes(after).added).toHaveLength(1);
    }
  });

  it('keeps the word, the gap and the comment of the line it changes', () => {
    const after = W.setProperty(BLOCK, 0, 'at', [0.5, driven('a', 2)]);
    expect(changes(after)).toEqual({
      added: ['  at       0.5, a.blue   # where'],
      gone: ['  at       a, flip b.green   # where'],
    });
    expect(changes(W.setProperty(BLOCK, 0, 'colour', [1, 0.5, 0])).added).toEqual([
      '  color    1, 0.5, 0',
    ]);
  });

  it('writes a colour as one value only where that means the same', () => {
    const colour = (to: Value[]) => {
      const after = W.setProperty(BLOCK, 0, 'colour', to);
      expect(sound(after).brushes[0].colour).toEqual(to);
      return changes(after).added[0].replace('  color    ', '');
    };
    expect(colour([0.5, 0.5, 0.5])).toBe('0.5');
    expect(colour([0, 1, 2].map(channel => driven('a', channel, 0.5)))).toBe('a x 0.5');
    expect(colour([driven('a'), driven('a'), driven('a')])).toBe('a.red');
    expect(colour([driven('a', 1), driven('a', 1), driven('a', 1)])).toBe('a.green');
    expect(colour([driven('a'), driven('b'), 0.2])).toBe('a, b, 0.2');
    expect(colour([driven('a'), driven('a', 1), driven('a', 1)])).toBe('a, a.green, a.green');
  });

  it('adds a property after the brush’s others, lined up with them', () => {
    const after = W.setProperty(BLOCK, 0, 'blend', 'screen');
    expect(changes(after)).toEqual({ added: ['  blend    screen'], gone: [] });
    expect(lines(after)[lines(BLOCK).indexOf('  opacity  0.06') + 1]).toBe('  blend    screen');
    expect(sound(after).brushes[0].blend).toBe('screen');
  });

  it('writes a sheet with its frames, or alone when it is one picture', () => {
    const sheet = (grid: number[]) =>
      changes(W.setProperty(BLOCK, 1, 'sheet', { file: 'Images/x.png', grid })).added;
    expect(sheet([5, 5])).toEqual(['  sheet    Images/x.png, 5 x 5']);
    expect(sheet([1, 1])).toEqual(['  sheet    Images/x.png']);
    expect(sound(W.setProperty(BLOCK, 1, 'size', [0.2, 0.3])).brushes[1].size).toEqual([0.2, 0.3]);
  });
});

describe('brushes', () => {
  const second = lines(BLOCK).slice(lines(BLOCK).indexOf('sprite'), -1);

  it('adds a brush after the last, with a blank line as the others have', () => {
    const after = W.addBrush(BLOCK, 'disc', [
      ['at', [0.5, driven('a')]],
      ['size', 0.1],
      ['colour', [1, 1, 1]],
    ]);
    expect(after).toBe(
      BLOCK.replace(
        '  frame    3\n',
        '  frame    3\n\ndisc\n  at       0.5, a\n  size     0.1\n  colour   1\n'
      )
    );
    expect(sound(after).brushes).toHaveLength(3);
  });

  it('starts the section in a block without one', () => {
    expect(W.addBrush('', 'disc', [['size', 0.1]])).toBe('BRUSHES\ndisc\n  size     0.1');
    expect(W.addBrush('OSCILLATORS\na ring 1 speed 1\n', 'disc', [])).toBe(
      'OSCILLATORS\na ring 1 speed 1\n\nBRUSHES\ndisc\n'
    );
  });

  it('moves a brush with its comment, and back again', () => {
    const moved = W.moveBrush(BLOCK, 0, 1);
    expect(lines(moved).slice(12, 12 + second.length)).toEqual(second);
    expect(lines(moved)[12 + second.length + 1]).toBe('# the big soft one');
    expect(changes(moved)).toEqual({ added: [], gone: [] });
    expect(sound(moved).brushes.map(brush => brush.kind)).toEqual(['sprite', 'disc']);
    expect(W.moveBrush(moved, 1, -1)).toBe(BLOCK);
    expect(W.moveBrush(BLOCK, 0, -1)).toBe(BLOCK);
    expect(W.moveBrush(BLOCK, 1, 1)).toBe(BLOCK);
  });

  it('duplicates a brush, and removing the copy gives the block back', () => {
    for (const index of [0, 1]) {
      const copied = W.duplicateBrush(BLOCK, index);
      const { brushes } = sound(copied);
      expect(brushes).toHaveLength(3);
      expect(brushes[index + 1]).toEqual(brushes[index]);
      expect(W.removeBrush(copied, index + 1)).toBe(BLOCK);
    }
  });

  it('removes a brush and its comment, and leaves the rest as it was', () => {
    const after = W.removeBrush(BLOCK, 0);
    expect(changes(after).added).toEqual([]);
    expect(lines(after).slice(11)).toEqual(['BRUSHES', ...second, '# the end']);
    expect(W.removeBrush('BRUSHES\ndisc\n  size 1', 0)).toBe('BRUSHES');
  });
});
