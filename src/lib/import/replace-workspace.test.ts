import { describe, expect, it, vi } from 'vitest';
import { replaceWorkspaceContents, type ReplaceStorage } from './replace-workspace.js';

function memoryStorage(initial: Record<string, Record<string, string>>) {
  const spaces = new Map(
    Object.entries(initial).map(([id, files]) => [id, new Map(Object.entries(files))])
  );
  const space = (id: string) => {
    if (!spaces.has(id)) spaces.set(id, new Map());
    return spaces.get(id)!;
  };
  const storage: ReplaceStorage = {
    listFiles: async id => [...space(id).keys()],
    readFile: async (id, path) =>
      new TextEncoder().encode(space(id).get(path)!).buffer as ArrayBuffer,
    writeFile: async (id, path, content) => {
      space(id).set(path, new TextDecoder().decode(content));
    },
    deleteFile: async (id, path) => {
      space(id).delete(path);
    },
    deleteWorkspace: async id => {
      spaces.delete(id);
    },
  };
  const read = (id: string) => (spaces.has(id) ? Object.fromEntries(spaces.get(id)!) : undefined);
  return { storage, space, read };
}

const epub = new File(['x'], 'book.epub');

describe('replaceWorkspaceContents', () => {
  it('swaps the book files in and keeps the local settings file', async () => {
    const { storage, space, read } = memoryStorage({
      book: {
        '.workspace-metadata.json': '{"draft_id":3}',
        'OEBPS/old.xhtml': 'old',
        'SOURCE/text/a.txt': 'mine',
      },
    });
    const unpack = async (_file: File, id: string) => {
      space(id).set('OEBPS/new.xhtml', 'new');
      space(id).set('SOURCE/text/a.txt', 'theirs');
      space(id).set('.workspace-metadata.json', '{}');
      return { success: true };
    };
    const before = vi.fn(async () => {
      expect(read('book')).toHaveProperty(['OEBPS/old.xhtml']);
    });
    await replaceWorkspaceContents(storage, unpack, 'book', epub, 'staging', before);
    expect(before).toHaveBeenCalledOnce();
    expect(read('book')).toEqual({
      '.workspace-metadata.json': '{"draft_id":3}',
      'OEBPS/new.xhtml': 'new',
      'SOURCE/text/a.txt': 'theirs',
    });
    expect(read('staging')).toBeUndefined();
  });

  it('changes nothing when the EPUB will not unpack', async () => {
    const { storage, read } = memoryStorage({ book: { 'OEBPS/old.xhtml': 'old' } });
    const unpack = async () => ({ success: false, error: 'Invalid EPUB structure' });
    const before = vi.fn(async () => {});
    await expect(
      replaceWorkspaceContents(storage, unpack, 'book', epub, 'staging', before)
    ).rejects.toThrow('Invalid EPUB structure');
    expect(before).not.toHaveBeenCalled();
    expect(read('book')).toEqual({ 'OEBPS/old.xhtml': 'old' });
    expect(read('staging')).toBeUndefined();
  });
});
