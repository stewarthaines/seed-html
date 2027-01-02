/**
 * What BookLocks promises, run twice like backend-contract.ts: on a fake
 * LockManager in the unit suite, and on the browser's own, one frame to a tab,
 * in `npm run test:storage`.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  BookLocks,
  BookOpenElsewhereError,
  type BookChannel,
  type BookLocksHost,
} from './book-locks.js';

/** One tab: its own view of the shared locks and channel. */
export interface TestTab {
  locks: LockManager;
  channel: BookChannel;
  /** The tab is closed, reloaded or crashes. */
  end(): void;
}

// `open` has to be enough for a free lock on a loaded machine.
const TIMES = { open: 400, answer: 200, save: 3000, idle: 30, leave: 60 };
const BOOK = 'workspace-a';
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
/** A channel that hears nothing: a suspended tab. */
const deaf: BookChannel = { postMessage: () => {}, addEventListener: () => {} };

export function describeBookLocks(name: string, makeTab: () => Promise<TestTab>): void {
  describe(`BookLocks on ${name}`, () => {
    const tabs: TestTab[] = [];
    afterEach(() => {
      for (const tab of tabs.splice(0)) tab.end();
    });

    async function open(host: Partial<BookLocksHost> = {}, suspended = false) {
      const tab = await makeTab();
      tabs.push(tab);
      const events: string[] = [];
      const books = new BookLocks(
        tab.locks,
        suspended ? deaf : tab.channel,
        {
          isBusy: () => false,
          closeBook: async () => void events.push('close'),
          showBook: async () => void events.push('show'),
          ...host,
        },
        TIMES
      );
      const save = (text: string, to: string[]) =>
        books.write(BOOK, async () => void to.push(text));
      return { tab, books, events, save };
    }

    it('lets one tab edit a book, and refuses the writes of the next', async () => {
      const [a, b] = [await open(), await open()];
      const file: string[] = [];
      expect(await a.books.open(BOOK)).toBe(true);
      expect(await b.books.open(BOOK)).toBe(false);
      await a.save('a', file);
      await expect(b.save('b', file)).rejects.toThrow(BookOpenElsewhereError);
      expect(file).toEqual(['a']);
    });

    it('lets each tab edit a different book', async () => {
      const [a, b] = [await open(), await open()];
      expect(await a.books.open(BOOK)).toBe(true);
      expect(await b.books.open('workspace-b')).toBe(true);
    });

    it('lets a book nobody has opened be written, as an import does', async () => {
      const [a, file] = [await open(), [] as string[]];
      await a.save('imported', file);
      expect(file).toEqual(['imported']);
    });

    it('frees the book when its tab goes away', async () => {
      const [a, b] = [await open(), await open()];
      await a.books.open(BOOK);
      await b.books.open(BOOK);
      a.tab.end();
      expect(await b.books.takeOver(BOOK)).toBe('editing');
      const c = await open();
      expect(await c.books.open(BOOK)).toBe(false);
    });

    it('takes the book over once the first tab has saved', async () => {
      const file: string[] = [];
      const a = await open({
        // Unsaved text goes out as the book closes, one slow write after another.
        closeBook: async () => {
          void a.books.write(BOOK, async () => {
            await wait(50);
            file.push('unsaved 1');
          });
          setTimeout(() => void a.save('unsaved 2', file), 60);
        },
      });
      const b = await open();
      await a.books.open(BOOK);
      await b.books.open(BOOK);
      expect(await b.books.takeOver(BOOK)).toBe('editing');
      await b.save('b', file);
      expect(file).toEqual(['unsaved 1', 'unsaved 2', 'b']);
      await expect(a.save('a', file)).rejects.toThrow(BookOpenElsewhereError);
      expect(a.events).toEqual(['show']);
    });

    it('leaves a busy tab alone', async () => {
      const [a, b] = [await open({ isBusy: () => true }), await open()];
      const file: string[] = [];
      await a.books.open(BOOK);
      expect(await b.books.takeOver(BOOK)).toBe('busy');
      await a.save('a', file);
      expect(file).toEqual(['a']);
      expect(a.events).toEqual([]);
    });

    it('takes the book from a suspended tab, which can’t write when it wakes', async () => {
      const [a, b] = [await open({}, true), await open()];
      const file: string[] = [];
      await a.books.open(BOOK);
      expect(await b.books.takeOver(BOOK)).toBe('editing');
      await expect(a.save('late', file)).rejects.toThrow(BookOpenElsewhereError);
      await b.save('b', file);
      await a.books.recheck();
      await wait(20);
      expect(file).toEqual(['b']);
      expect(a.events).toEqual(['close', 'show']);
    });

    it('lets go of a book left for another, after its last saves', async () => {
      const [a, b] = [await open(), await open()];
      const file: string[] = [];
      await a.books.open(BOOK);
      a.books.leave(BOOK);
      await a.save('last', file);
      await wait(250);
      expect(await b.books.open(BOOK)).toBe(true);
      await expect(a.save('later', file)).rejects.toThrow(BookOpenElsewhereError);
      expect(file).toEqual(['last']);
    });

    it('keeps a book that was left and opened again', async () => {
      const [a, b] = [await open(), await open()];
      await a.books.open(BOOK);
      a.books.leave(BOOK);
      await a.books.open(BOOK);
      await wait(250);
      expect(await b.books.open(BOOK)).toBe(false);
    });

    it('deletes or updates a book only when no other tab has it', async () => {
      const [a, b] = [await open(), await open()];
      await a.books.open(BOOK);
      const change = async () => 'changed';
      await expect(b.books.withBook(BOOK, change)).rejects.toThrow(BookOpenElsewhereError);
      expect(await a.books.withBook(BOOK, change)).toBe('changed');
      a.tab.end();
      expect(await b.books.withBook(BOOK, change)).toBe('changed');
      const c = await open();
      expect(await c.books.open(BOOK)).toBe(true);
    });
  });
}
