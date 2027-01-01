import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceService } from '../services/workspace/workspace.service.js';
import { discardUnsaved, editorSaves, unsavedFiles } from './editor-saves.svelte.js';

const PATH = 'SOURCE/text/one.txt';

/** A workspace service with only the write the saves use. */
function storage() {
  const writeFile = vi.fn(async (_workspaceId: string, _path: string, _content: string) => {});
  return { writeFile, service: { writeFile } as unknown as WorkspaceService };
}

describe('editorSaves', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    discardUnsaved('book');
    vi.useRealTimers();
  });

  it('gives every view of a book the same saves', () => {
    const { service } = storage();
    expect(editorSaves(service)).toBe(editorSaves(service));
    expect(editorSaves(storage().service)).not.toBe(editorSaves(service));
  });

  it('stores the text and says which file was saved', async () => {
    const { service, writeFile } = storage();
    const saved = vi.fn();
    const listener = (event: Event) => saved((event as CustomEvent).detail);
    window.addEventListener('seed:source-text-saved', listener);

    editorSaves(service).schedule('book', PATH, () => 'typed');
    await vi.runAllTimersAsync();
    window.removeEventListener('seed:source-text-saved', listener);

    expect(writeFile).toHaveBeenCalledExactlyOnceWith('book', PATH, 'typed');
    expect(saved).toHaveBeenCalledExactlyOnceWith({ workspaceId: 'book', path: PATH });
    expect(unsavedFiles).toEqual([]);
  });

  it('lists a file that could not be stored until a later try stores it', async () => {
    const { service, writeFile } = storage();
    writeFile.mockRejectedValueOnce(new Error('out of space'));

    editorSaves(service).schedule('book', PATH, () => 'typed');
    await vi.advanceTimersByTimeAsync(2000);
    expect(unsavedFiles).toMatchObject([{ workspaceId: 'book', path: PATH }]);

    await vi.runAllTimersAsync();
    expect(writeFile).toHaveBeenCalledTimes(2);
    expect(unsavedFiles).toEqual([]);
  });

  it('does not try again when another tab has the book', async () => {
    const { service, writeFile } = storage();
    const elsewhere = Object.assign(new Error('open elsewhere'), {
      name: 'BookOpenElsewhereError',
    });
    writeFile.mockRejectedValue(new Error('write failed', { cause: elsewhere }));

    editorSaves(service).schedule('book', PATH, () => 'typed');
    await vi.advanceTimersByTimeAsync(30_000);

    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(unsavedFiles).toEqual([]);
  });

  it('drops the waiting text of a deleted book', async () => {
    const { service, writeFile } = storage();
    writeFile.mockRejectedValue(new Error('out of space'));

    editorSaves(service).schedule('book', PATH, () => 'typed');
    await vi.advanceTimersByTimeAsync(2000);
    discardUnsaved('book');
    await vi.advanceTimersByTimeAsync(30_000);

    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(unsavedFiles).toEqual([]);
  });

  it('keeps a copy of text typed just before the page is hidden, until it is stored', async () => {
    const { service, writeFile } = storage();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

    editorSaves(service).schedule('book', PATH, () => 'typed');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockRestore();
    expect(Object.keys(localStorage)).toEqual([`seedhtml_unsaved/book/${PATH}`]);

    await vi.runAllTimersAsync();
    expect(writeFile).toHaveBeenCalledExactlyOnceWith('book', PATH, 'typed');
    expect(Object.keys(localStorage)).toEqual([]);
  });
});
