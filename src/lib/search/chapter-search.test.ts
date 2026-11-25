import { describe, it, expect } from 'vitest';
import {
  searchChapters,
  nearestMatch,
  isMatchAt,
  normalizeLineEndings,
  isSearchableQuery,
} from './chapter-search';

const ch = (id: string, text: string) => ({ id, text });

describe('searchChapters', () => {
  it('finds hits case-insensitively, grouped by chapter in the order given', () => {
    const result = searchChapters(
      [ch('a', 'The cat. the end.'), ch('b', 'Nothing here.'), ch('c', 'THE')],
      'the'
    );
    expect(result.truncated).toBe(false);
    expect(result.groups.map(g => [g.id, g.count])).toEqual([
      ['a', 2],
      ['c', 1],
    ]);
    expect(result.groups[0].matches.map(m => [m.start, m.end, m.match])).toEqual([
      [0, 3, 'The'],
      [9, 12, 'the'],
    ]);
  });

  it('treats the query literally', () => {
    const result = searchChapters([ch('a', 'a.b axb (x) [y] $z')], 'a.b');
    expect(result.groups[0].count).toBe(1);
    expect(searchChapters([ch('a', 'see (x) and [y]')], '(x)').groups[0].matches[0].start).toBe(4);
    expect(searchChapters([ch('a', 'path a/b-c')], 'a/b-c').groups[0].count).toBe(1);
  });

  it('matches markup in the source', () => {
    expect(searchChapters([ch('a', 'an _emphasised_ word')], '_emphasised_').groups[0].count).toBe(
      1
    );
  });

  it('does not overlap hits', () => {
    const result = searchChapters([ch('a', 'aaaa')], 'aa');
    expect(result.groups[0].matches.map(m => m.start)).toEqual([0, 2]);
  });

  it('finds adjacent hits', () => {
    expect(searchChapters([ch('a', 'abab')], 'ab').groups[0].count).toBe(2);
  });

  it('returns nothing for an empty or whitespace-only query', () => {
    expect(searchChapters([ch('a', 'text')], '').groups).toEqual([]);
    expect(searchChapters([ch('a', 'a  b')], '   ').groups).toEqual([]);
    expect(isSearchableQuery(' x ')).toBe(true);
  });

  it('keeps offsets right after a character whose lower case is longer', () => {
    // 'İ'.toLowerCase() is two code units; a lowercase-then-indexOf search
    // would report 'word' one place late.
    const text = 'İstanbul word';
    const match = searchChapters([ch('a', text)], 'word').groups[0].matches[0];
    expect(text.slice(match.start, match.end)).toBe('word');
  });

  it('matches composed queries against decomposed source and back', () => {
    const composed = 'café';
    const decomposed = 'café';
    const a = searchChapters([ch('a', `a ${decomposed} b`)], composed).groups[0];
    expect(a.count).toBe(1);
    expect(a.matches[0].match).toBe(decomposed);
    expect(searchChapters([ch('a', `a ${composed} b`)], decomposed).groups[0].count).toBe(1);
  });

  it('handles characters outside the BMP', () => {
    const text = 'x 😀 smile 😀';
    const result = searchChapters([ch('a', text)], '😀');
    expect(result.groups[0].matches.map(m => text.slice(m.start, m.end))).toEqual(['😀', '😀']);
  });

  it('cuts context at line breaks and trims it', () => {
    const m = searchChapters([ch('a', 'first line\n  the needle here  \nnext')], 'needle').groups[0]
      .matches[0];
    expect(m.before).toBe('the ');
    expect(m.after).toBe(' here');
  });

  it('shortens long context with an ellipsis', () => {
    const text = `${'x'.repeat(100)} needle ${'y'.repeat(200)}`;
    const m = searchChapters([ch('a', text)], 'needle').groups[0].matches[0];
    expect(m.before.startsWith('…')).toBe(true);
    expect(m.after.endsWith('…')).toBe(true);
    expect(m.before.length).toBeLessThanOrEqual(41);
    expect(m.after.length).toBeLessThanOrEqual(81);
  });

  it('caps listed hits across chapters and marks the result truncated', () => {
    const result = searchChapters(
      [ch('a', 'x '.repeat(3)), ch('b', 'x '.repeat(4)), ch('c', 'x')],
      'x',
      5
    );
    expect(result.truncated).toBe(true);
    expect(result.groups.map(g => [g.id, g.count, g.matches.length])).toEqual([
      ['a', 3, 3],
      ['b', 4, 2],
    ]);
  });

  it('is not truncated when the hits exactly fill the limit', () => {
    const result = searchChapters([ch('a', 'x x')], 'x', 2);
    expect(result.truncated).toBe(false);
  });
});

describe('normalizeLineEndings', () => {
  it('turns CRLF and CR into LF, as a textarea does', () => {
    expect(normalizeLineEndings('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
  });

  it('keeps offsets aligned with the textarea after CRLF lines', () => {
    const text = normalizeLineEndings('one\r\ntwo\r\nneedle');
    const m = searchChapters([ch('a', text)], 'needle').groups[0].matches[0];
    expect(m.start).toBe(8);
  });
});

describe('nearestMatch', () => {
  const text = 'ა x ა y ა';

  it('returns the hit nearest the position', () => {
    expect(nearestMatch(text, 'ა', 5)).toEqual({ start: 4, end: 5 });
    expect(nearestMatch(text, 'ა', 0)).toEqual({ start: 0, end: 1 });
    expect(nearestMatch(text, 'ა', 100)).toEqual({ start: 8, end: 9 });
  });

  it('works for one-character queries', () => {
    expect(nearestMatch('abc', 'b', 0)).toEqual({ start: 1, end: 2 });
  });

  it('returns null when there is no hit or no query', () => {
    expect(nearestMatch('abc', 'z', 0)).toBeNull();
    expect(nearestMatch('abc', ' ', 0)).toBeNull();
  });
});

describe('isMatchAt', () => {
  it('checks the range holds a hit, case-insensitively', () => {
    expect(isMatchAt('The cat', 'the', 0, 3)).toBe(true);
    expect(isMatchAt('The cat', 'cat', 0, 3)).toBe(false);
    expect(isMatchAt('The cat', 'the', 0, 4)).toBe(false);
    expect(isMatchAt('ab', 'ab', 0, 5)).toBe(false);
  });
});
