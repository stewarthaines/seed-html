/**
 * One tab edits a book at a time. Two tabs each hold the whole book in memory,
 * so the one that saves last would undo the other's work without a word.
 *
 * Editing a book means holding a Web Lock named after it. The browser drops the
 * lock when the tab closes, reloads or crashes, so nothing is left behind to
 * shut an author out. A tab that is still there can be asked for the book: it
 * saves, lets go, and carries on read-only. One that doesn't answer (iPad
 * Safari suspends tabs in the background) has the lock taken from it.
 *
 * Every write to a book goes through `write`, which asks the browser whether
 * the lock is still this tab's. A suspended tab wakes up with its saves still
 * queued, and they can run before it hears that it lost the book.
 */

/** A write to a book that another tab is editing. */
export class BookOpenElsewhereError extends Error {
  constructor(public readonly workspaceId: string) {
    super('This book is open in another tab, so nothing was changed here');
    this.name = 'BookOpenElsewhereError';
  }
}

export interface BookLocksHost {
  /** True while something that must not be cut short, like packaging, is using the book. */
  isBusy(workspaceId: string): boolean;
  /** Close the book here, sending its unsaved text on its way to storage. */
  closeBook(workspaceId: string): Promise<void>;
  /** The book now belongs to another tab: show it as it is in storage. */
  showBook(workspaceId: string): Promise<void>;
}

/** The part of BroadcastChannel used here. */
export interface BookChannel {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}

type Message = { type: 'ask' | 'saving' | 'busy'; id: string };

interface Hold {
  release: () => void;
  clientId?: string;
}

export interface BookLocksTimes {
  /** How long opening waits for a lock: a reloading tab may meet its old self. */
  open: number;
  /** How long an asked tab has to answer before it counts as suspended. */
  answer: number;
  /** How long a tab that did answer has to save. */
  save: number;
  /** No write for this long means the closed book's saves are done. */
  idle: number;
  /** The same for a book left for another one, where nobody is waiting. */
  leave: number;
}

const TIMES: BookLocksTimes = { open: 500, answer: 2000, save: 20000, idle: 300, leave: 3000 };

const LOCK_PREFIX = 'seedhtml-book-';
export const BOOK_CHANNEL = 'seedhtml-books';

export class BookLocks {
  /** Books this tab edits, or has just left. */
  private held = new Map<string, Hold>();
  /** Books this tab has shown but may not write to. */
  private shut = new Set<string>();
  /** Books left for another, and the timer that lets each go. */
  private leaving = new Map<string, ReturnType<typeof setTimeout>>();
  private writes = new Map<string, { active: number; last: number }>();
  private busyAnswer: ((id: string) => void) | null = null;
  private savingAnswer: ((id: string) => void) | null = null;
  private times: BookLocksTimes;

  constructor(
    private locks: LockManager,
    private channel: BookChannel,
    private host: BookLocksHost,
    times: Partial<BookLocksTimes> = {}
  ) {
    this.times = { ...TIMES, ...times };
    channel.addEventListener('message', event => {
      const { type, id } = event.data as Message;
      if (type === 'ask') void this.answer(id);
      else if (type === 'busy') this.busyAnswer?.(id);
      else if (type === 'saving') this.savingAnswer?.(id);
    });
  }

  /** Open a book for editing. False when another tab has it: show it read-only. */
  async open(id: string): Promise<boolean> {
    clearTimeout(this.leaving.get(id));
    this.leaving.delete(id);
    if (this.held.has(id)) return true;
    if (await this.acquireWithin(id, this.times.open)) return true;
    this.shut.add(id);
    return false;
  }

  /** This tab has moved on from a book. It is let go once its last saves are in. */
  leave(id: string): void {
    if (!this.held.has(id)) return;
    clearTimeout(this.leaving.get(id));
    const check = () => {
      if (this.quietFor(id) >= this.times.leave) {
        this.leaving.delete(id);
        this.release(id);
      } else {
        this.leaving.set(id, setTimeout(check, this.times.leave));
      }
    };
    this.leaving.set(id, setTimeout(check, this.times.leave));
  }

  /**
   * Take a book over from the tab that has it. 'busy' when that tab is in the
   * middle of something. On 'editing' this tab has the lock, and must read the
   * book again before changing it.
   */
  async takeOver(id: string): Promise<'editing' | 'busy'> {
    if (this.held.has(id)) return 'editing';
    const giveUp = new AbortController();
    let busy = false;
    let timer = setTimeout(() => giveUp.abort(), this.times.answer);
    this.busyAnswer = from => {
      if (from !== id) return;
      busy = true;
      giveUp.abort();
    };
    this.savingAnswer = from => {
      if (from !== id) return;
      clearTimeout(timer);
      timer = setTimeout(() => giveUp.abort(), this.times.save);
    };
    try {
      // In the queue before asking, so the lock comes straight here.
      const acquired = this.acquire(id, { signal: giveUp.signal });
      this.post('ask', id);
      if (await acquired) return 'editing';
    } finally {
      clearTimeout(timer);
      this.busyAnswer = null;
      this.savingAnswer = null;
    }
    if (busy) return 'busy';
    await this.acquire(id, { steal: true });
    return 'editing';
  }

  /** Change a book that need not be open here (delete, update), or refuse. */
  async withBook<T>(id: string, change: () => Promise<T>): Promise<T> {
    if (this.held.has(id)) return change();
    const wasShut = this.shut.has(id);
    if (!(await this.acquireWithin(id, this.times.open))) throw new BookOpenElsewhereError(id);
    try {
      return await change();
    } finally {
      this.release(id);
      if (!wasShut) this.shut.delete(id);
    }
  }

  /**
   * Run a write to a book's files. A book this tab never opened is let through:
   * one being imported or duplicated is known to no other tab.
   */
  async write<T>(id: string, write: () => Promise<T>): Promise<T> {
    if (this.shut.has(id)) throw new BookOpenElsewhereError(id);
    const count = this.writes.get(id) ?? { active: 0, last: 0 };
    this.writes.set(id, count);
    count.active++;
    try {
      if (this.held.has(id) && !(await this.stillHeld(id))) throw new BookOpenElsewhereError(id);
      return await write();
    } finally {
      count.active--;
      count.last = Date.now();
    }
  }

  /** Notice a book that was taken while this tab was suspended. */
  async recheck(): Promise<void> {
    for (const id of [...this.held.keys()]) await this.stillHeld(id);
  }

  private async answer(id: string): Promise<void> {
    if (!this.held.has(id) || !(await this.stillHeld(id))) return;
    if (this.host.isBusy(id)) {
      this.post('busy', id);
      return;
    }
    this.post('saving', id);
    clearTimeout(this.leaving.get(id));
    this.leaving.delete(id);
    await this.host.closeBook(id);
    while (this.quietFor(id) < this.times.idle) {
      await new Promise(resolve => setTimeout(resolve, this.times.idle / 3));
    }
    this.release(id);
    await this.host.showBook(id);
  }

  private post(type: Message['type'], id: string): void {
    this.channel.postMessage({ type, id } satisfies Message);
  }

  private quietFor(id: string): number {
    const count = this.writes.get(id);
    if (!count) return Infinity;
    return count.active > 0 ? 0 : Date.now() - count.last;
  }

  private release(id: string): void {
    const hold = this.held.get(id);
    this.held.delete(id);
    this.shut.add(id);
    hold?.release();
  }

  /** Another tab took the book. */
  private async lose(id: string): Promise<void> {
    if (!this.held.delete(id)) return;
    clearTimeout(this.leaving.get(id));
    this.leaving.delete(id);
    this.shut.add(id);
    await this.host.closeBook(id);
    await this.host.showBook(id);
  }

  private async stillHeld(id: string): Promise<boolean> {
    const hold = this.held.get(id);
    if (!hold) return false;
    if ((await this.holder(id)) === hold.clientId) return true;
    void this.lose(id);
    return false;
  }

  private async holder(id: string): Promise<string | undefined> {
    const { held } = await this.locks.query();
    return held?.find(lock => lock.name === LOCK_PREFIX + id)?.clientId;
  }

  private async acquireWithin(id: string, ms: number): Promise<boolean> {
    const giveUp = new AbortController();
    const timer = setTimeout(() => giveUp.abort(), ms);
    try {
      return await this.acquire(id, { signal: giveUp.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  /** False when `signal` ended the wait. */
  private acquire(id: string, options: LockOptions): Promise<boolean> {
    return new Promise((resolve, reject) => {
      let hold: Hold | null = null;
      this.locks
        .request(LOCK_PREFIX + id, options, async () => {
          const clientId = await this.holder(id);
          await new Promise<void>(release => {
            hold = { release, clientId };
            this.held.set(id, hold);
            this.shut.delete(id);
            resolve(true);
          });
        })
        .catch(error => {
          // Stolen: a held lock's request fails when another tab takes it.
          if (hold) {
            if (this.held.get(id) === hold) void this.lose(id);
          } else if ((error as DOMException).name === 'AbortError') resolve(false);
          else reject(error);
        });
    });
  }
}

/**
 * Null where the browser has no locks to offer: a page served over plain http
 * from another machine, or one in a sandboxed frame. Books open there as they
 * did before, with nothing to stop a second tab.
 */
export async function createBookLocks(host: BookLocksHost): Promise<BookLocks | null> {
  if (!navigator.locks || typeof BroadcastChannel === 'undefined') return null;
  try {
    await navigator.locks.query();
  } catch (error) {
    if ((error as DOMException).name === 'SecurityError') return null;
    throw error;
  }
  return new BookLocks(navigator.locks, new BroadcastChannel(BOOK_CHANNEL), host);
}
