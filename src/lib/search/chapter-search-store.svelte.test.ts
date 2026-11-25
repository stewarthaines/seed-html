import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ChapterSearchStore, type ChapterTextReader } from './chapter-search-store.svelte';

const texts: Record<string, Record<string, string>> = {
  w1: { a: 'one cat\r\ntwo cat', b: 'no match', c: 'cat' },
  w2: { a: 'dog' },
};

function makeReader() {
  const reader = vi.fn<ChapterTextReader>(async (ws, id) => texts[ws]?.[id] ?? null);
  return reader;
}

async function settle() {
  await vi.advanceTimersByTimeAsync(250);
}

describe('ChapterSearchStore', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('searches every chapter, normalising line endings, after a pause', async () => {
    const store = new ChapterSearchStore();
    store.attach('w1', ['a', 'b', 'c'], makeReader());
    store.setQuery('cat');
    expect(store.result).toBeNull();
    await settle();
    expect(store.result?.groups.map(g => [g.id, g.count])).toEqual([
      ['a', 2],
      ['c', 1],
    ]);
    // 'one cat\ntwo cat': the second hit sits after a single \n.
    expect(store.result?.groups[0].matches[1].start).toBe(12);
  });

  it('reads each chapter once and re-reads only invalidated ones', async () => {
    const reader = makeReader();
    const store = new ChapterSearchStore();
    store.attach('w1', ['a', 'b', 'c'], reader);
    store.setQuery('cat');
    await settle();
    expect(reader).toHaveBeenCalledTimes(3);
    store.invalidate('w1', ['SOURCE/text/c.txt', 'SOURCE/styles/x.css']);
    await settle();
    expect(reader).toHaveBeenCalledTimes(4);
    expect(reader).toHaveBeenLastCalledWith('w1', 'c');
  });

  it('ignores invalidations for another book', async () => {
    const reader = makeReader();
    const store = new ChapterSearchStore();
    store.attach('w1', ['a'], reader);
    store.setQuery('cat');
    await settle();
    store.invalidate('w2', ['SOURCE/text/a.txt']);
    await settle();
    expect(reader).toHaveBeenCalledTimes(1);
  });

  it('resets everything when the book changes', async () => {
    const store = new ChapterSearchStore();
    store.attach('w1', ['a'], makeReader());
    store.setOpen(true);
    store.setQuery('cat');
    await settle();
    store.attach('w2', ['a'], makeReader());
    expect(store.open).toBe(false);
    expect(store.query).toBe('');
    expect(store.result).toBeNull();
  });

  it('discards a run overtaken by a book switch', async () => {
    let release: () => void = () => {};
    const slow = vi.fn<ChapterTextReader>(
      () => new Promise(resolve => (release = () => resolve('cat')))
    );
    const store = new ChapterSearchStore();
    store.attach('w1', ['a'], slow);
    store.setQuery('cat');
    await settle();
    store.attach('w2', ['a'], makeReader());
    release();
    await settle();
    expect(store.result).toBeNull();
  });

  it('re-runs when the chapter list changes and drops departed chapters', async () => {
    const reader = makeReader();
    const store = new ChapterSearchStore();
    store.attach('w1', ['a', 'c'], reader);
    store.setQuery('cat');
    await settle();
    store.attach('w1', ['c'], reader);
    await settle();
    expect(store.result?.groups.map(g => g.id)).toEqual(['c']);
  });

  it('clears results when the query empties', async () => {
    const store = new ChapterSearchStore();
    store.attach('w1', ['a'], makeReader());
    store.setQuery('cat');
    await settle();
    store.setQuery('  ');
    expect(store.result).toBeNull();
  });

  it('steps through hits across chapters, wrapping', async () => {
    const store = new ChapterSearchStore();
    store.attach('w1', ['a', 'b', 'c'], makeReader());
    store.setQuery('cat');
    await settle();
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      const hit = store.neighbour(1)!;
      store.current = { chapterId: hit.chapterId, ordinal: hit.ordinal };
      order.push(`${hit.chapterId}:${hit.ordinal}`);
    }
    expect(order).toEqual(['a:0', 'a:1', 'c:0', 'a:0']);
    store.current = { chapterId: 'a', ordinal: 0 };
    expect(store.neighbour(-1)).toMatchObject({ chapterId: 'c', ordinal: 0 });
  });

  it('opens a hit through select-spine-item with its range', async () => {
    const store = new ChapterSearchStore();
    store.attach('w1', ['c'], makeReader());
    store.setQuery('cat');
    await settle();
    const seen: unknown[] = [];
    const listener = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener('select-spine-item', listener);
    store.openHit(store.hitFor({ chapterId: 'c', ordinal: 0 })!);
    window.removeEventListener('select-spine-item', listener);
    expect(seen).toEqual([{ itemId: 'c', selection: { start: 0, end: 3, query: 'cat' } }]);
    expect(store.current).toEqual({ chapterId: 'c', ordinal: 0 });
  });

  it('clamps the current hit after a re-run', async () => {
    const store = new ChapterSearchStore();
    const local = { a: 'cat cat cat' };
    store.attach('w1', ['a'], async (_ws, id) => local[id as 'a'] ?? null);
    store.setQuery('cat');
    await settle();
    store.current = { chapterId: 'a', ordinal: 2 };
    local.a = 'cat';
    store.invalidate('w1', ['SOURCE/text/a.txt']);
    await settle();
    expect(store.current).toEqual({ chapterId: 'a', ordinal: 0 });
  });
});
