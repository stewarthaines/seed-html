/**
 * Which books may run their scripts in this browser (process/SCRIPT_EXPOSURE.md,
 * phase 3). Each book has a record, kept in the same storage as the books but
 * outside any book's own files, so a book can't bring its own answer and the
 * records last as long as the books do.
 *
 * A book made here is open. One that arrives from elsewhere is held, and so is
 * one with no record, so a path that forgets to say fails safe.
 */
import { workspaceIsReadOnly } from '../source/source-utils.js';
import { BOOK_SCRIPTS_WORKSPACE_ID } from '../workspace/types.js';
import { isReleasedScript, type ScriptRules } from './script-policy.js';

/** What the records need from storage. */
export interface BookScriptsStorage {
  createWorkspace(id: string): Promise<unknown>;
  listFiles(workspaceId: string): Promise<string[]>;
  fileExists(workspaceId: string, path: string): Promise<boolean>;
  readTextFile(workspaceId: string, path: string): Promise<string>;
  writeTextFile(workspaceId: string, path: string, content: string): Promise<unknown>;
  deleteFile(workspaceId: string, path: string): Promise<unknown>;
}

interface BookRecord {
  open: boolean;
  /** Hashes of scripts that ran while the book was open. They run without
   *  asking if the book is held again, so an Update that changes only the text
   *  asks nothing. */
  ran: string[];
}

const HELD: BookRecord = { open: false, ran: [] };
const SETTLED = 'settled.json';
const pathFor = (id: string) => `books/${id}.json`;

export class BookScripts {
  /** The open project's record. */
  private current = $state.raw<{ id: string; record: BookRecord } | null>(null);
  /** Goes up whenever the open project's scripts are held or allowed. */
  revision = $state(0);

  constructor(private storage: BookScriptsStorage) {}

  /** Read a book's record. Call before the book is shown. */
  async load(id: string): Promise<void> {
    this.show(id, await this.read(id));
  }

  isHeld(id: string | null | undefined): boolean {
    return !(this.current && this.current.id === id && this.current.record.open);
  }

  rulesFor(id: string): ScriptRules {
    const record = this.current?.id === id ? this.current.record : HELD;
    const ran = new Set(record.ran);
    return { held: !record.open, isKnown: hash => isReleasedScript(hash) || ran.has(hash) };
  }

  /** The author chose Run scripts, or the book was made here. */
  async open(id: string): Promise<void> {
    await this.save(id, { ...(await this.read(id)), open: true });
  }

  /** The book arrived, or was replaced by a copy, from elsewhere. */
  async hold(id: string): Promise<void> {
    await this.save(id, { ...(await this.read(id)), open: false });
  }

  /** A duplicate is as trusted as the book it was made from. */
  async copy(fromId: string, toId: string): Promise<void> {
    await this.save(toId, await this.read(fromId));
  }

  async forget(id: string): Promise<void> {
    if (await this.storage.fileExists(BOOK_SCRIPTS_WORKSPACE_ID, pathFor(id)).catch(() => false)) {
      await this.storage.deleteFile(BOOK_SCRIPTS_WORKSPACE_ID, pathFor(id));
    }
    if (this.current?.id === id) this.current = null;
  }

  /** Note the scripts an open book just ran. */
  async remember(id: string, hashes: Iterable<string>): Promise<void> {
    if (this.isHeld(id)) return;
    const known = new Set(this.current!.record.ran);
    const fresh = [...new Set(hashes)].filter(hash => !known.has(hash) && !isReleasedScript(hash));
    if (fresh.length === 0) return;
    const record = { open: true, ran: [...known, ...fresh] };
    // Not a change of permission: the frame on screen stays.
    this.current = { id, record };
    await this.write(id, record);
  }

  /**
   * The first run with records: books already in this browser run their scripts
   * as before. The app can't tell where they came from, and asking about all of
   * them would teach people to click through. A book with no SOURCE/ had a
   * switch of its own, off to begin with, and keeps that answer.
   */
  async settleExisting(ids: string[], allowedReadOnly: string[]): Promise<void> {
    await this.storage.createWorkspace(BOOK_SCRIPTS_WORKSPACE_ID);
    if (await this.storage.fileExists(BOOK_SCRIPTS_WORKSPACE_ID, SETTLED)) return;
    for (const id of ids) {
      if (await this.storage.fileExists(BOOK_SCRIPTS_WORKSPACE_ID, pathFor(id))) continue;
      const readOnly = workspaceIsReadOnly(await this.storage.listFiles(id));
      await this.write(id, { open: !readOnly || allowedReadOnly.includes(id), ran: [] });
    }
    await this.storage.writeTextFile(BOOK_SCRIPTS_WORKSPACE_ID, SETTLED, '{}');
  }

  private show(id: string, record: BookRecord): void {
    this.current = { id, record };
    this.revision += 1;
  }

  private async save(id: string, record: BookRecord): Promise<void> {
    await this.write(id, record);
    if (this.current?.id === id) this.show(id, record);
  }

  private async write(id: string, record: BookRecord): Promise<void> {
    await this.storage.writeTextFile(
      BOOK_SCRIPTS_WORKSPACE_ID,
      pathFor(id),
      JSON.stringify(record)
    );
  }

  private async read(id: string): Promise<BookRecord> {
    try {
      const text = await this.storage.readTextFile(BOOK_SCRIPTS_WORKSPACE_ID, pathFor(id));
      const value = JSON.parse(text) as Partial<BookRecord> | null;
      return {
        open: value?.open === true,
        ran: Array.isArray(value?.ran) ? value.ran.filter(h => typeof h === 'string') : [],
      };
    } catch {
      return HELD; // no record, or one that can't be read
    }
  }
}
