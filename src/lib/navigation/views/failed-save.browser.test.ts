import { mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Toast from '../../components/Toast.svelte';
import { failOn, openWriteView, type } from '../../test/write-view.svelte.js';

const notice = () => document.querySelector('[role="alert"]')?.textContent ?? '';

describe('typing that cannot be saved', () => {
  const cleanups: (() => unknown)[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const cleanup of cleanups.splice(0)) await cleanup();
    localStorage.clear();
  });

  it('says so, keeps the text, and saves it once it can', async () => {
    const toast = mount(Toast, { target: document.body });
    cleanups.push(() => unmount(toast));
    const book = await openWriteView({ one: 'Before', two: 'Second' });
    cleanups.push(book.close);

    const mend = failOn('createWritable', 'one.txt');
    type(await book.textarea('Before'), 'Ten minutes of work');
    await vi.waitFor(() => expect(notice()).toContain('Not saved: one.txt'), { timeout: 3000 });
    expect(await book.stored('one')).toBe('Before');

    // Going to another chapter and back shows the newer text, not the stored one.
    book.select('two');
    await book.textarea('Second');
    book.select('one');
    await book.textarea('Ten minutes of work');
    expect(notice()).toContain('one.txt');

    mend();
    await vi.waitFor(async () => expect(await book.stored('one')).toBe('Ten minutes of work'), {
      timeout: 7000,
    });
    await vi.waitFor(() => expect(notice()).toBe(''));
  });
});
