/**
 * Pending-saves manager: debounced, workspace-safe file persistence for
 * editor surfaces. See API.md (contract) and process/PENDING_SAVES.md
 * (design rationale).
 *
 * The manager owns every save timer so no component touches setTimeout for
 * persistence. The invariants it enforces, each the lesson of a real bug:
 *
 * - Save identity (workspaceId, path) is captured at SCHEDULE time; the
 *   fire-time closure reads nothing reactive. A pending save can therefore
 *   never follow the UI into a different project (the cross-project clobber
 *   incident: same-named chapters collide on workspace-relative paths).
 * - Content is pulled at FIRE time, so coalesced schedules save the latest
 *   text. Callers guarantee getContent stays valid until the key settles;
 *   invalidateWorkspace() reads content synchronously so callers may tear
 *   down their stores immediately after it returns.
 * - An epoch, bumped by invalidateWorkspace(), orphans every scheduled fire
 *   and every pending onSaved. It is re-checked after the write's await:
 *   a workspace switch that lands mid-write suppresses side effects that
 *   would otherwise touch the NEW workspace's preview objects.
 * - Writes are serialized per key, so a slow older write can never land on
 *   top of a newer one.
 * - Text that could not be written is kept and tried again until it is saved,
 *   replaced by a newer edit, or dropped with its file or book.
 */

export interface PendingSavesConfig {
  /** The single write path. Injected: a service adapter in production, a
      recording fake in tests. */
  write: (workspaceId: string, path: string, content: string) => Promise<void>;
  /** Default debounce delay in ms. */
  delay?: number;
  /** True for a failure that must not be tried again: the text is dropped. */
  isRefusal?: (error: unknown) => boolean;
  /** Told of every file whose latest text is not stored, when that changes. */
  onUnsavedChange?: (files: UnsavedFile[]) => void;
}

export interface UnsavedFile {
  workspaceId: string;
  path: string;
}

export interface UnstoredText extends UnsavedFile {
  text: string;
}

export interface ScheduleOptions {
  delay?: number;
  /** Post-save side effects. Runs only when the epoch is unchanged after the
      write settles; never runs on flush. */
  onSaved?: (content: string) => void;
}

export interface PendingSaves {
  schedule(
    workspaceId: string,
    path: string,
    getContent: () => string,
    opts?: ScheduleOptions
  ): void;
  invalidateWorkspace(): void;
  flush(workspaceId: string, path: string): void;
  flushAll(): void;
  saveNow(): UnstoredText[];
  cancel(workspaceId: string, path: string): void;
  discardWorkspace(workspaceId: string): void;
  unsaved(workspaceId: string, path: string): string | null;
  settled(): Promise<void>;
}

const DEFAULT_DELAY = 300;
const RETRY_DELAY = 5000;

interface PendingEntry {
  workspaceId: string;
  path: string;
  getContent: () => string;
  onSaved?: (content: string) => void;
  epoch: number;
  /** What was read for the write, once there is one. */
  text?: string;
  timer: ReturnType<typeof setTimeout>;
}

export function createPendingSaves(config: PendingSavesConfig): PendingSaves {
  const defaultDelay = config.delay ?? DEFAULT_DELAY;

  let epoch = 0;
  const pending = new Map<string, PendingEntry>();
  /** Tail of the per-key write chain (serialization). */
  const chains = new Map<string, Promise<void>>();
  /** The newest entry handed to a write, per key; an older one's failure is moot. */
  const latest = new Map<string, PendingEntry>();
  /** Text whose write failed, waiting for its retry. */
  const failed = new Map<
    string,
    { entry: PendingEntry; content: string; retry: ReturnType<typeof setTimeout> }
  >();
  let activeWrites = 0;
  let settleWaiters: Array<() => void> = [];

  const keyOf = (workspaceId: string, path: string) => `${workspaceId}\u0000${path}`;

  function maybeSettle(): void {
    if (pending.size === 0 && activeWrites === 0 && settleWaiters.length > 0) {
      const waiters = settleWaiters;
      settleWaiters = [];
      waiters.forEach(resolve => resolve());
    }
  }

  function unsavedChanged(): void {
    config.onUnsavedChange?.(
      [...failed.values()].map(({ entry }) => ({
        workspaceId: entry.workspaceId,
        path: entry.path,
      }))
    );
  }

  function clearFailed(key: string): void {
    const failure = failed.get(key);
    if (!failure) return;
    clearTimeout(failure.retry);
    failed.delete(key);
    unsavedChanged();
  }

  /** Chain a write onto the key's queue. onSaved (when provided) runs only if
      the epoch is still `entryEpoch` after the write resolves. */
  function enqueueWrite(key: string, entry: PendingEntry, content: string, withOnSaved: boolean) {
    activeWrites++;
    entry.text = content;
    latest.set(key, entry);
    clearTimeout(failed.get(key)?.retry);
    const write = async () => {
      try {
        await config.write(entry.workspaceId, entry.path, content);
      } catch (error) {
        console.error('[pending-saves] write failed:', entry.path, error);
        if (latest.get(key) !== entry) return;
        if (config.isRefusal?.(error)) {
          latest.delete(key);
          clearFailed(key);
          return;
        }
        // A newer edit still waiting for its pause will do the writing instead.
        const retry = setTimeout(() => {
          if (!pending.has(key)) enqueueWrite(key, entry, content, withOnSaved);
        }, RETRY_DELAY);
        failed.set(key, { entry, content, retry });
        unsavedChanged();
        return;
      }
      if (latest.get(key) === entry) {
        latest.delete(key);
        clearFailed(key);
      }
      if (withOnSaved && entry.epoch === epoch) entry.onSaved?.(content);
    };
    const prev = chains.get(key) ?? Promise.resolve();
    const next = prev
      .then(write)
      .catch(error => console.error('[pending-saves] after saving:', entry.path, error))
      .finally(() => {
        activeWrites--;
        if (chains.get(key) === next) {
          chains.delete(key);
        }
        maybeSettle();
      });
    chains.set(key, next);
  }

  function fire(key: string): void {
    const entry = pending.get(key);
    if (!entry) return;
    pending.delete(key);
    if (entry.epoch !== epoch) {
      // Orphaned by invalidateWorkspace(); its content was flushed there.
      maybeSettle();
      return;
    }
    enqueueWrite(key, entry, entry.getContent(), true);
  }

  /** Cancel the timer and write immediately (no onSaved). Content is read
      synchronously so the caller may tear down its stores on return. */
  function flushEntry(key: string, entry: PendingEntry): void {
    clearTimeout(entry.timer);
    pending.delete(key);
    let content: string;
    try {
      content = entry.getContent();
    } catch (error) {
      console.error('[pending-saves] flush could not read content:', entry.path, error);
      maybeSettle();
      return;
    }
    enqueueWrite(key, entry, content, false);
  }

  function drop(key: string): void {
    clearTimeout(pending.get(key)?.timer);
    pending.delete(key);
    latest.delete(key);
    clearFailed(key);
    maybeSettle();
  }

  return {
    schedule(workspaceId, path, getContent, opts) {
      const key = keyOf(workspaceId, path);
      const existing = pending.get(key);
      if (existing) {
        clearTimeout(existing.timer);
      }
      const entry: PendingEntry = {
        workspaceId,
        path,
        getContent,
        onSaved: opts?.onSaved,
        epoch,
        timer: setTimeout(() => fire(key), opts?.delay ?? defaultDelay),
      };
      pending.set(key, entry);
    },

    invalidateWorkspace() {
      epoch++;
      for (const [key, entry] of [...pending]) {
        flushEntry(key, entry);
      }
    },

    flush(workspaceId, path) {
      const key = keyOf(workspaceId, path);
      const entry = pending.get(key);
      if (entry) {
        flushEntry(key, entry);
      }
    },

    flushAll() {
      for (const [key, entry] of [...pending]) {
        flushEntry(key, entry);
      }
    },

    saveNow() {
      for (const [key, entry] of [...pending]) {
        clearTimeout(entry.timer);
        fire(key);
      }
      return [...latest.values()].map(({ workspaceId, path, text = '' }) => ({
        workspaceId,
        path,
        text,
      }));
    },

    cancel(workspaceId, path) {
      drop(keyOf(workspaceId, path));
    },

    discardWorkspace(workspaceId) {
      for (const key of new Set([...pending.keys(), ...latest.keys()])) {
        if (key.startsWith(keyOf(workspaceId, ''))) drop(key);
      }
    },

    unsaved(workspaceId, path) {
      return failed.get(keyOf(workspaceId, path))?.content ?? null;
    },

    settled() {
      if (pending.size === 0 && activeWrites === 0) {
        return Promise.resolve();
      }
      return new Promise<void>(resolve => {
        settleWaiters.push(resolve);
      });
    },
  };
}
