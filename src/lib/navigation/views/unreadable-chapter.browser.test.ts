import { afterEach, describe, expect, it, vi } from 'vitest';
import { failOn, openWriteView, type } from '../../test/write-view.svelte.js';

describe('a chapter whose text cannot be read', () => {
  let close = async () => {};
  afterEach(async () => {
    vi.restoreAllMocks();
    await close();
    localStorage.clear();
  });

  it('says so, takes no typing, and opens again once it can be read', async () => {
    const book = await openWriteView({ one: 'First words', two: 'Second words' });
    close = book.close;
    await book.textarea('First words');

    const mend = failOn('getFile', 'two.txt');
    book.select('two');
    await vi.waitFor(
      () => expect(document.body.textContent).toContain('two.txt could not be read'),
      { timeout: 5000 }
    );
    const area = await book.textarea('');
    expect(area.readOnly).toBe(true);
    type(area, 'x');
    await new Promise(resolve => setTimeout(resolve, 600));

    mend();
    expect(await book.stored('two')).toBe('Second words');
    expect(await book.stored('one')).toBe('First words');

    book.select('one');
    await book.textarea('First words');
    expect(document.body.textContent).not.toContain('could not be read');
    book.select('two');
    type(await book.textarea('Second words'), 'New words');
    await vi.waitFor(async () => expect(await book.stored('two')).toBe('New words'));
  });

  it('a chapter with no text file yet still opens for writing', async () => {
    const book = await openWriteView({ one: null });
    close = book.close;
    type(await book.textarea(''), 'Begun');
    await vi.waitFor(async () => expect(await book.stored('one')).toBe('Begun'));
  });
});
