import { beforeEach, describe, expect, it } from 'vitest';
import { BookScripts, type BookScriptsStorage } from './book-scripts.svelte';

const files = new Map<string, string>();
const key = (id: string, path: string) => `${id}/${path}`;
const storage: BookScriptsStorage = {
  createWorkspace: async () => {},
  listFiles: async id =>
    [...files.keys()].filter(k => k.startsWith(`${id}/`)).map(k => k.slice(id.length + 1)),
  fileExists: async (id, path) => files.has(key(id, path)),
  readTextFile: async (id, path) => {
    const text = files.get(key(id, path));
    if (text === undefined) throw new Error('not found');
    return text;
  },
  writeTextFile: async (id, path, content) => void files.set(key(id, path), content),
  deleteFile: async (id, path) => void files.delete(key(id, path)),
};

let books: BookScripts;
beforeEach(() => {
  files.clear();
  books = new BookScripts(storage);
});

describe('which books may run their scripts', () => {
  it('holds a book with no record, or one that can’t be read', async () => {
    await books.load('a');
    expect(books.isHeld('a')).toBe(true);
    files.set('book-scripts/books/a.json', '{"open":"yes"');
    await books.load('a');
    expect(books.isHeld('a')).toBe(true);
  });

  it('holds every book but the one that was opened', async () => {
    await books.open('a');
    await books.load('a');
    expect(books.isHeld('a')).toBe(false);
    expect(books.isHeld('b')).toBe(true);
    expect(books.isHeld(null)).toBe(true);
  });

  it('after an update runs what ran before, and nothing new', async () => {
    await books.open('a');
    await books.load('a');
    await books.remember('a', ['ran']);
    const before = books.revision;
    await books.hold('a');
    expect(books.revision).toBeGreaterThan(before);
    const rules = books.rulesFor('a');
    expect(rules.held).toBe(true);
    expect(rules.isKnown('ran')).toBe(true);
    expect(rules.isKnown('new')).toBe(false);
  });

  it('remembers nothing for a held book', async () => {
    await books.load('a');
    await books.remember('a', ['x']);
    expect(books.rulesFor('a').isKnown('x')).toBe(false);
  });

  it('gives a duplicate its book’s answer, and drops a deleted book’s', async () => {
    await books.open('a');
    await books.copy('a', 'b');
    await books.load('b');
    expect(books.isHeld('b')).toBe(false);
    await books.forget('b');
    await books.load('b');
    expect(books.isHeld('b')).toBe(true);
  });
});

describe('books already in the browser', () => {
  it('are opened once, and later arrivals are not', async () => {
    files.set('old/SOURCE/settings.json', '{}');
    await books.settleExisting(['old'], []);
    files.set('later/SOURCE/settings.json', '{}');
    await books.settleExisting(['old', 'later'], []);
    await books.load('old');
    expect(books.isHeld('old')).toBe(false);
    await books.load('later');
    expect(books.isHeld('later')).toBe(true);
  });

  it('with no SOURCE/ keep the answer their own switch had', async () => {
    files.set('off/OEBPS/a.xhtml', '');
    files.set('on/OEBPS/a.xhtml', '');
    await books.settleExisting(['off', 'on'], ['on']);
    await books.load('off');
    expect(books.isHeld('off')).toBe(true);
    await books.load('on');
    expect(books.isHeld('on')).toBe(false);
  });
});
