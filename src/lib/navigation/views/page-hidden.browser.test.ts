import { afterEach, expect, it, vi } from 'vitest';
import { failOn, openWriteView, type } from '../../test/write-view.svelte.js';

let close = async () => {};
afterEach(async () => {
  vi.restoreAllMocks();
  await close();
  localStorage.clear();
});

const copies = () => Object.keys(localStorage).filter(key => key.startsWith('seedhtml_unsaved/'));

function hidePage() {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
}

it('typing is saved as the page goes out of sight, with a copy until it is', async () => {
  const book = await openWriteView({ one: 'Before' });
  close = book.close;
  type(await book.textarea('Before'), 'Last words');
  hidePage();
  // At once: a reload would end the page here.
  expect(copies()).toHaveLength(1);
  expect(localStorage.getItem(copies()[0])).toContain('Last words');
  await vi.waitFor(async () => expect(await book.stored('one')).toBe('Last words'));
  await vi.waitFor(() => expect(copies()).toHaveLength(0));
});

it('the copy stays while the file cannot be written', async () => {
  const book = await openWriteView({ one: 'Before' });
  close = book.close;
  failOn('createWritable', 'one.txt');
  type(await book.textarea('Before'), 'Last words');
  hidePage();
  await new Promise(resolve => setTimeout(resolve, 500));
  expect(copies()).toHaveLength(1);
});
