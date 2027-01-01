/** BookLocks on a fake LockManager. book-locks.browser.test.ts runs the same on a real one. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeBookLocks, type TestTab } from './book-locks-contract.js';
import { createBookLocks } from './book-locks.js';

interface Request {
  name: string;
  clientId: string;
  grant: () => void;
  fail: (error: Error) => void;
}

/** One browser's locks and channel, shared by its tabs. */
class FakeBrowser {
  private held = new Map<string, Request>();
  private queue: Request[] = [];
  private listeners = new Map<string, (event: MessageEvent) => void>();
  private tabs = 0;

  tab(): TestTab {
    const clientId = `tab-${++this.tabs}`;
    const request = (name: string, options: LockOptions, work: () => Promise<unknown>) =>
      new Promise((resolve, reject) => {
        const entry: Request = {
          name,
          clientId,
          fail: reject,
          grant: () => {
            this.held.set(name, entry);
            work()
              .then(resolve, reject)
              .finally(() => this.free(entry));
          },
        };
        const abort = () => new DOMException('ended', 'AbortError');
        if (options.steal) {
          this.held.get(name)?.fail(abort());
          entry.grant();
          return;
        }
        this.queue.push(entry);
        options.signal?.addEventListener('abort', () => {
          if (!this.queue.includes(entry)) return;
          this.queue = this.queue.filter(other => other !== entry);
          reject(abort());
        });
        this.next(name);
      });
    return {
      locks: {
        request,
        query: async () => ({
          held: [...this.held.values()].map(({ name, clientId }) => ({ name, clientId })),
        }),
      } as unknown as LockManager,
      channel: {
        addEventListener: (_type, listener) => this.listeners.set(clientId, listener),
        postMessage: data => {
          for (const [id, listener] of this.listeners) {
            if (id !== clientId) queueMicrotask(() => listener({ data } as MessageEvent));
          }
        },
      },
      end: () => {
        this.listeners.delete(clientId);
        this.queue = this.queue.filter(entry => entry.clientId !== clientId);
        for (const entry of [...this.held.values()]) {
          if (entry.clientId === clientId) this.free(entry);
        }
      },
    };
  }

  private free(entry: Request): void {
    if (this.held.get(entry.name) !== entry) return;
    this.held.delete(entry.name);
    this.next(entry.name);
  }

  private next(name: string): void {
    if (this.held.has(name)) return;
    const entry = this.queue.find(other => other.name === name);
    if (!entry) return;
    this.queue = this.queue.filter(other => other !== entry);
    entry.grant();
  }
}

const browser = new FakeBrowser();
describeBookLocks('fake locks', async () => browser.tab());

describe('createBookLocks', () => {
  afterEach(() => vi.unstubAllGlobals());
  const host = { isBusy: () => false, closeBook: async () => {}, showBook: async () => {} };

  it('is null where the browser has no locks, or refuses them', async () => {
    vi.stubGlobal('navigator', {});
    expect(await createBookLocks(host)).toBeNull();
    const query = () => Promise.reject(new DOMException('no', 'SecurityError'));
    vi.stubGlobal('navigator', { locks: { query } });
    expect(await createBookLocks(host)).toBeNull();
  });
});
