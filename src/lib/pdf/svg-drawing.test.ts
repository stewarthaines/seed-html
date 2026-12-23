import { describe, it, expect } from 'vitest';
import { addressable, multiply, paintOf, shapePath } from './svg-drawing.js';

// describeSvg asks the browser for matrices and character positions, which
// happy-dom doesn't have; these are the parts that don't.

describe('paintOf', () => {
  it('reads a colour, and its opacity when below 1', () => {
    expect(paintOf('rgb(26, 26, 26)', '1')).toEqual({ color: '#1a1a1a' });
    expect(paintOf('rgba(0, 128, 0, 0.5)', '0.5')).toEqual({ color: '#008000', opacity: 0.25 });
  });

  it('is null for what paints nothing', () => {
    expect(paintOf('none', '1')).toBeNull();
    expect(paintOf('rgba(0, 0, 0, 0)', '1')).toBeNull();
    expect(paintOf('rgb(0, 0, 0)', '0')).toBeNull();
  });
});

describe('multiply', () => {
  it('applies the second matrix first', () => {
    expect(multiply([0.75, 0, 0, 0.75, 10, 20], [2, 0, 0, 2, 4, 8])).toEqual([
      1.5, 0, 0, 1.5, 13, 26,
    ]);
  });
});

describe('shapePath', () => {
  const values = (v: Record<string, number>) => (name: string) => v[name] ?? 0;

  it('draws a line, a rectangle and a circle', () => {
    expect(shapePath('line', values({ x1: 1, y1: 2, x2: 3, y2: 4 }))).toBe('M1 2L3 4');
    expect(shapePath('rect', values({ x: 1, y: 2, width: 10, height: 5 }))).toBe('M1 2h10v5h-10z');
    expect(shapePath('circle', values({ cx: 5, cy: 5, r: 2 }))).toBe(
      'M3 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0z'
    );
  });

  it('draws nothing for a shape of no size', () => {
    expect(shapePath('rect', values({ width: 10 }))).toBe('');
    expect(shapePath('ellipse', values({ rx: 3 }))).toBe('');
  });
});

describe('addressable', () => {
  const chars = (nodes: { data: string; keepsSpace: boolean }[]) =>
    addressable(nodes)
      .map(c => c.char)
      .join('');

  it('collapses white space as SVG does, across nodes', () => {
    expect(
      chars([
        { data: '\n  one \n', keepsSpace: false },
        { data: ' two  ', keepsSpace: false },
      ])
    ).toBe('one two');
  });

  it('keeps white space where the style does', () => {
    expect(chars([{ data: ' a  b ', keepsSpace: true }])).toBe(' a  b ');
  });
});
