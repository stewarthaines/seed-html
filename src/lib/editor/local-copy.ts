/**
 * A copy of text that isn't stored yet, kept in localStorage while the page is
 * out of sight. A reload or a closed tab ends the page before a file write can
 * finish, and localStorage is the one store that is written at once. The copy
 * goes when the write does finish; if it never did, the text is put back when
 * the book is next opened.
 */
import type { UnstoredText } from './pending-saves.js';

const PREFIX = 'seedhtml_unsaved/';
const bookPrefix = (workspaceId: string) => `${PREFIX}${workspaceId}/`;

interface Copy {
  text: string;
  /** When it was kept, to compare with the file's own time. */
  time: number;
}

/** The parts of storage that putting text back needs. */
export interface RestoreTarget {
  listFiles(workspaceId: string): Promise<string[]>;
  getFileInfo(workspaceId: string, path: string): Promise<{ lastModified: Date }>;
  writeFile(workspaceId: string, path: string, text: string): Promise<void>;
}

export function keepLocalCopies(files: UnstoredText[]): void {
  for (const { workspaceId, path, text } of files) {
    try {
      const copy: Copy = { text, time: Date.now() };
      localStorage.setItem(bookPrefix(workspaceId) + path, JSON.stringify(copy));
    } catch (error) {
      console.error(`No room for a copy of ${path}:`, error);
    }
  }
}

/** The file now holds this text, so a copy of the same text is done with. */
export function dropLocalCopy(workspaceId: string, path: string, text: string): void {
  const key = bookPrefix(workspaceId) + path;
  const copy = localStorage.getItem(key);
  if (copy !== null && (JSON.parse(copy) as Copy).text === text) localStorage.removeItem(key);
}

const keysOf = (workspaceId: string) =>
  Object.keys(localStorage).filter(key => key.startsWith(bookPrefix(workspaceId)));

/** The book is gone, and its copies with it. */
export function forgetLocalCopies(workspaceId: string): void {
  for (const key of keysOf(workspaceId)) localStorage.removeItem(key);
}

/**
 * Put back the text a book's files never received. A file written since the
 * copy was kept is left alone, as is one that has left the book.
 */
export async function restoreLocalCopies(
  workspaceId: string,
  target: RestoreTarget
): Promise<void> {
  const keys = keysOf(workspaceId);
  if (keys.length === 0) return;
  const files = await target.listFiles(workspaceId);
  for (const key of keys) {
    const path = key.slice(bookPrefix(workspaceId).length);
    const { text, time } = JSON.parse(localStorage.getItem(key)!) as Copy;
    if (files.includes(path)) {
      const { lastModified } = await target.getFileInfo(workspaceId, path);
      if (lastModified.getTime() < time) await target.writeFile(workspaceId, path, text);
    }
    localStorage.removeItem(key);
  }
}
