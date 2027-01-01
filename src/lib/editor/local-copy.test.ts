import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dropLocalCopy,
  forgetLocalCopies,
  keepLocalCopies,
  restoreLocalCopies,
} from './local-copy.js';

const BOOK = 'workspace-a';
const PATH = 'SOURCE/text/one.txt';

/** A book whose files were last written at these times. */
function book(files: Record<string, number>) {
  return {
    listFiles: vi.fn(async () => Object.keys(files)),
    getFileInfo: async (_id: string, path: string) => ({ lastModified: new Date(files[path]) }),
    writeFile: vi.fn(async () => {}),
  };
}

describe('text kept while the page is out of sight', () => {
  beforeEach(() => localStorage.clear());
  const keep = (text: string) => keepLocalCopies([{ workspaceId: BOOK, path: PATH, text }]);
  const earlier = () => Date.now() - 60_000;

  it('goes into the book when it never reached the file, and only once', async () => {
    keep('last words');
    const target = book({ [PATH]: earlier() });
    await restoreLocalCopies(BOOK, target);
    await restoreLocalCopies(BOOK, target);
    expect(target.writeFile).toHaveBeenCalledExactlyOnceWith(BOOK, PATH, 'last words');
  });

  it('never replaces a file written since', async () => {
    keep('last words');
    const target = book({ [PATH]: Date.now() + 1000 });
    await restoreLocalCopies(BOOK, target);
    expect(target.writeFile).not.toHaveBeenCalled();
  });

  it('does not bring back a file that has left the book', async () => {
    keep('last words');
    const target = book({ 'SOURCE/text/two.txt': earlier() });
    await restoreLocalCopies(BOOK, target);
    expect(target.writeFile).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });

  it('stays for the next time when it cannot be put back', async () => {
    keep('last words');
    const target = book({ [PATH]: earlier() });
    target.writeFile.mockRejectedValueOnce(new Error('full'));
    await expect(restoreLocalCopies(BOOK, target)).rejects.toThrow('full');
    await restoreLocalCopies(BOOK, target);
    expect(target.writeFile).toHaveBeenCalledTimes(2);
  });

  it('is done with once the file holds the same text, but not an older one', async () => {
    keep('new');
    dropLocalCopy(BOOK, PATH, 'old');
    expect(localStorage.length).toBe(1);
    dropLocalCopy(BOOK, PATH, 'new');
    expect(localStorage.length).toBe(0);
  });

  it('goes with its book, and leaves the others', async () => {
    keep('words');
    keepLocalCopies([{ workspaceId: 'workspace-b', path: PATH, text: 'other' }]);
    forgetLocalCopies(BOOK);
    expect(localStorage.length).toBe(1);
  });
});
