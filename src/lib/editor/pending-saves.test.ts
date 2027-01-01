import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createPendingSaves, type PendingSaves } from './pending-saves';

interface WriteCall {
  workspaceId: string;
  path: string;
  content: string;
}

function recordingWriter() {
  const calls: WriteCall[] = [];
  const write = vi.fn(async (workspaceId: string, path: string, content: string) => {
    calls.push({ workspaceId, path, content });
  });
  return { calls, write };
}

/** A writer whose promises resolve only when released, for in-flight tests. */
function gatedWriter() {
  const calls: WriteCall[] = [];
  const gates: Array<() => void> = [];
  const write = vi.fn((workspaceId: string, path: string, content: string) => {
    calls.push({ workspaceId, path, content });
    return new Promise<void>(resolve => {
      gates.push(resolve);
    });
  });
  const releaseAll = () => {
    while (gates.length) gates.shift()!();
  };
  return { calls, write, releaseAll };
}

describe('pending-saves', () => {
  let manager: PendingSaves | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(async () => {
    vi.useRealTimers();
    manager = null;
    vi.restoreAllMocks();
  });

  it('debounces: repeated schedules of one key produce one write with the latest content', async () => {
    const { calls, write } = recordingWriter();
    manager = createPendingSaves({ write });

    let content = 'v1';
    manager.schedule('ws-a', 'SOURCE/text/contents.txt', () => content);
    content = 'v2';
    manager.schedule('ws-a', 'SOURCE/text/contents.txt', () => content);
    content = 'v3';
    manager.schedule('ws-a', 'SOURCE/text/contents.txt', () => content);

    await vi.advanceTimersByTimeAsync(300);
    await manager.settled();

    expect(calls).toEqual([
      { workspaceId: 'ws-a', path: 'SOURCE/text/contents.txt', content: 'v3' },
    ]);
  });

  it('keeps different keys independent and concurrent', async () => {
    const { calls, write } = recordingWriter();
    manager = createPendingSaves({ write });

    manager.schedule('ws-a', 'a.txt', () => 'A');
    manager.schedule('ws-a', 'b.txt', () => 'B');

    await vi.advanceTimersByTimeAsync(300);
    await manager.settled();

    expect(calls).toHaveLength(2);
    expect(calls.map(c => c.path).sort()).toEqual(['a.txt', 'b.txt']);
  });

  it('honors per-schedule delay overrides', async () => {
    const { calls, write } = recordingWriter();
    manager = createPendingSaves({ write });

    manager.schedule('ws-a', 'page.css', () => 'css', { delay: 500 });

    await vi.advanceTimersByTimeAsync(300);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(200);
    await manager.settled();
    expect(calls).toHaveLength(1);
  });

  it('cross-project clobber: a save scheduled in workspace A never writes into workspace B', async () => {
    const { calls, write } = recordingWriter();
    manager = createPendingSaves({ write });
    const onSavedA = vi.fn();

    // Both projects have a chapter named `contents` — the incident's collision.
    manager.schedule('ws-a', 'SOURCE/text/contents.txt', () => 'A text', { onSaved: onSavedA });
    manager.invalidateWorkspace(); // user switches project

    manager.schedule('ws-b', 'SOURCE/text/contents.txt', () => 'B text');
    await vi.advanceTimersByTimeAsync(300);
    await manager.settled();

    // A's content flushed to A; B's content saved to B; nothing crossed.
    expect(calls).toEqual([
      { workspaceId: 'ws-a', path: 'SOURCE/text/contents.txt', content: 'A text' },
      { workspaceId: 'ws-b', path: 'SOURCE/text/contents.txt', content: 'B text' },
    ]);
    expect(onSavedA).not.toHaveBeenCalled();
  });

  it('flush-on-switch preserves the last keystrokes before the switch', async () => {
    const { calls, write } = recordingWriter();
    manager = createPendingSaves({ write });

    let content = 'draft';
    manager.schedule('ws-a', 'chapter.txt', () => content);
    content = 'draft + last keystrokes';
    manager.invalidateWorkspace();
    await manager.settled();

    expect(calls).toEqual([
      { workspaceId: 'ws-a', path: 'chapter.txt', content: 'draft + last keystrokes' },
    ]);
    // The orphaned timer must not produce a second write.
    await vi.advanceTimersByTimeAsync(1000);
    await manager.settled();
    expect(calls).toHaveLength(1);
  });

  it('suppresses onSaved when the workspace switches while the write is in flight', async () => {
    const { calls, write, releaseAll } = gatedWriter();
    manager = createPendingSaves({ write });
    const onSaved = vi.fn();

    manager.schedule('ws-a', 'chapter.txt', () => 'text', { onSaved });
    await vi.advanceTimersByTimeAsync(300); // fires; write now in flight

    expect(calls).toHaveLength(1);
    manager.invalidateWorkspace(); // switch lands mid-write
    releaseAll();
    await manager.settled();

    expect(calls).toEqual([{ workspaceId: 'ws-a', path: 'chapter.txt', content: 'text' }]);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('runs onSaved with the saved content when no switch intervenes', async () => {
    const { write } = recordingWriter();
    manager = createPendingSaves({ write });
    const onSaved = vi.fn();

    manager.schedule('ws-a', 'chapter.txt', () => 'text', { onSaved });
    await vi.advanceTimersByTimeAsync(300);
    await manager.settled();

    expect(onSaved).toHaveBeenCalledExactlyOnceWith('text');
  });

  it('serializes writes per key: a newer write waits for the older one and lands last', async () => {
    const { calls, write, releaseAll } = gatedWriter();
    manager = createPendingSaves({ write });

    manager.schedule('ws-a', 'chapter.txt', () => 'old');
    await vi.advanceTimersByTimeAsync(300); // write('old') in flight, unresolved

    manager.schedule('ws-a', 'chapter.txt', () => 'new');
    await vi.advanceTimersByTimeAsync(300); // fired, but must queue behind 'old'

    expect(calls.map(c => c.content)).toEqual(['old']);
    releaseAll(); // resolve 'old'; the chained 'new' write starts…
    await vi.advanceTimersByTimeAsync(0);
    releaseAll(); // …and gets its own gate released
    await manager.settled();
    expect(calls.map(c => c.content)).toEqual(['old', 'new']);
  });

  it('flushAll writes everything pending, without onSaved, and clears timers', async () => {
    const { calls, write } = recordingWriter();
    manager = createPendingSaves({ write });
    const onSaved = vi.fn();

    manager.schedule('ws-a', 'a.txt', () => 'A', { onSaved });
    manager.schedule('ws-a', 'b.txt', () => 'B', { onSaved });
    manager.flushAll();
    await manager.settled();

    expect(calls).toHaveLength(2);
    expect(onSaved).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    await manager.settled();
    expect(calls).toHaveLength(2); // no duplicate writes from cleared timers
  });

  it('flush targets one key and leaves the rest pending', async () => {
    const { calls, write } = recordingWriter();
    manager = createPendingSaves({ write });

    manager.schedule('ws-a', 'a.txt', () => 'A');
    manager.schedule('ws-a', 'b.txt', () => 'B');
    manager.flush('ws-a', 'a.txt');
    // b.txt's timer is still pending, so settled() must not resolve yet —
    // drain only the flush write's microtasks.
    await vi.advanceTimersByTimeAsync(0);

    expect(calls).toEqual([{ workspaceId: 'ws-a', path: 'a.txt', content: 'A' }]);
    await vi.advanceTimersByTimeAsync(300);
    await manager.settled();
    expect(calls).toHaveLength(2);
  });

  it('flush survives a getContent that throws (store torn down early): logs, no write', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { calls, write } = recordingWriter();
    manager = createPendingSaves({ write });

    manager.schedule('ws-a', 'chapter.txt', () => {
      throw new Error('store destroyed');
    });
    manager.invalidateWorkspace();
    await manager.settled();

    expect(calls).toHaveLength(0);
    expect(error).toHaveBeenCalled();
  });

  it('cancel drops a pending save without writing', async () => {
    const { calls, write } = recordingWriter();
    manager = createPendingSaves({ write });

    manager.schedule('ws-a', 'broken.js', () => 'not valid js');
    manager.cancel('ws-a', 'broken.js');
    await vi.advanceTimersByTimeAsync(1000);
    await manager.settled();

    expect(calls).toHaveLength(0);
  });

  it('logs and swallows write failures; the next edit re-schedules cleanly', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls: WriteCall[] = [];
    let failNext = true;
    const write = vi.fn(async (workspaceId: string, path: string, content: string) => {
      if (failNext) {
        failNext = false;
        throw new Error('disk full');
      }
      calls.push({ workspaceId, path, content });
    });
    manager = createPendingSaves({ write });
    const onSaved = vi.fn();

    manager.schedule('ws-a', 'chapter.txt', () => 'v1', { onSaved });
    await vi.advanceTimersByTimeAsync(300);
    await manager.settled();
    expect(calls).toHaveLength(0);
    expect(onSaved).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();

    manager.schedule('ws-a', 'chapter.txt', () => 'v2', { onSaved });
    await vi.advanceTimersByTimeAsync(300);
    await manager.settled();
    expect(calls).toEqual([{ workspaceId: 'ws-a', path: 'chapter.txt', content: 'v2' }]);
    expect(onSaved).toHaveBeenCalledExactlyOnceWith('v2');
  });

  it('saveNow writes at once, with onSaved, and returns all that is not stored yet', async () => {
    const { calls, write, releaseAll } = gatedWriter();
    manager = createPendingSaves({ write });
    const onSaved = vi.fn();
    manager.schedule('ws-a', 'one.txt', () => 'one');
    await vi.advanceTimersByTimeAsync(300);
    manager.schedule('ws-a', 'two.txt', () => 'two', { onSaved });

    // One is being written, the other was still waiting for its pause.
    expect(manager.saveNow()).toEqual([
      { workspaceId: 'ws-a', path: 'one.txt', text: 'one' },
      { workspaceId: 'ws-a', path: 'two.txt', text: 'two' },
    ]);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(2);
    releaseAll();
    await manager.settled();
    expect(onSaved).toHaveBeenCalledWith('two');
    expect(manager.saveNow()).toEqual([]);
  });

  describe('text that could not be written', () => {
    /** Writes fail while `full`. */
    function fullDevice() {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const device = { full: true, files: new Map<string, string>() };
      const onUnsavedChange = vi.fn();
      const write = vi.fn(async (workspaceId: string, path: string, content: string) => {
        if (device.full) throw new Error('disk full');
        device.files.set(`${workspaceId}/${path}`, content);
      });
      return {
        device,
        write,
        onUnsavedChange,
        saves: createPendingSaves({ write, onUnsavedChange }),
      };
    }

    it('is reported, kept and tried again until it is stored', async () => {
      const { device, onUnsavedChange, saves } = fullDevice();
      const onSaved = vi.fn();
      saves.schedule('ws-a', 'one.txt', () => 'words', { onSaved });
      await vi.advanceTimersByTimeAsync(300);

      expect(onUnsavedChange.mock.calls.at(-1)).toEqual([
        [{ workspaceId: 'ws-a', path: 'one.txt' }],
      ]);
      expect(saves.unsaved('ws-a', 'one.txt')).toBe('words');
      await vi.advanceTimersByTimeAsync(5000);
      expect(saves.unsaved('ws-a', 'one.txt')).toBe('words');

      device.full = false;
      await vi.advanceTimersByTimeAsync(5000);
      expect(device.files.get('ws-a/one.txt')).toBe('words');
      expect(onSaved).toHaveBeenCalledExactlyOnceWith('words');
      expect(onUnsavedChange.mock.calls.at(-1)).toEqual([[]]);
      expect(saves.unsaved('ws-a', 'one.txt')).toBeNull();
    });

    it('is kept after a flush and a switch of book, and goes to its own book', async () => {
      const { device, saves } = fullDevice();
      const onSaved = vi.fn();
      saves.schedule('ws-a', 'one.txt', () => 'words', { onSaved });
      saves.invalidateWorkspace();
      await vi.advanceTimersByTimeAsync(0);
      device.full = false;
      await vi.advanceTimersByTimeAsync(5000);

      expect([...device.files]).toEqual([['ws-a/one.txt', 'words']]);
      expect(onSaved).not.toHaveBeenCalled();
    });

    it('never lands on a newer edit', async () => {
      const { device, write, saves } = fullDevice();
      saves.schedule('ws-a', 'one.txt', () => 'old');
      await vi.advanceTimersByTimeAsync(300);
      await vi.advanceTimersByTimeAsync(4900);
      device.full = false;
      // The old text's retry comes due while this waits for its pause.
      saves.schedule('ws-a', 'one.txt', () => 'new');
      await vi.advanceTimersByTimeAsync(20000);

      expect(write.mock.calls.map(call => call[2])).toEqual(['old', 'new']);
      expect(device.files.get('ws-a/one.txt')).toBe('new');
      expect(saves.unsaved('ws-a', 'one.txt')).toBeNull();
    });

    it('is dropped with its file, and with its book', async () => {
      const { device, onUnsavedChange, saves } = fullDevice();
      saves.schedule('ws-a', 'one.txt', () => 'one');
      saves.schedule('ws-a', 'two.txt', () => 'two');
      saves.schedule('ws-b', 'one.txt', () => 'other');
      await vi.advanceTimersByTimeAsync(300);
      saves.cancel('ws-b', 'one.txt');
      saves.discardWorkspace('ws-a');
      expect(onUnsavedChange.mock.calls.at(-1)).toEqual([[]]);

      device.full = false;
      await vi.advanceTimersByTimeAsync(20000);
      expect(device.files.size).toBe(0);
    });

    it('is dropped when the write was refused for good', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const write = vi.fn().mockRejectedValueOnce(new Error('disk full'));
      write.mockRejectedValue(new Error('refused'));
      const onUnsavedChange = vi.fn();
      const isRefusal = (error: unknown) => (error as Error).message === 'refused';
      const saves = createPendingSaves({ write, onUnsavedChange, isRefusal });
      saves.schedule('ws-a', 'one.txt', () => 'words');
      await vi.advanceTimersByTimeAsync(300);
      expect(saves.unsaved('ws-a', 'one.txt')).toBe('words');
      await vi.advanceTimersByTimeAsync(20000);

      expect(write).toHaveBeenCalledTimes(2);
      expect(saves.unsaved('ws-a', 'one.txt')).toBeNull();
      expect(onUnsavedChange.mock.calls.at(-1)).toEqual([[]]);
    });

    it('is not kept when its book was discarded during the write', async () => {
      const { saves } = fullDevice();
      saves.schedule('ws-a', 'one.txt', () => 'one');
      saves.flushAll();
      saves.discardWorkspace('ws-a');
      await vi.advanceTimersByTimeAsync(0);
      expect(saves.unsaved('ws-a', 'one.txt')).toBeNull();
    });
  });

  it('settled resolves only after timers and writes quiesce', async () => {
    const { write, releaseAll } = gatedWriter();
    manager = createPendingSaves({ write });

    manager.schedule('ws-a', 'chapter.txt', () => 'text');
    let resolved = false;
    const wait = manager.settled().then(() => {
      resolved = true;
    });

    await vi.advanceTimersByTimeAsync(300); // fired, write in flight
    expect(resolved).toBe(false);
    releaseAll();
    await wait;
    expect(resolved).toBe(true);

    // Quiet manager resolves immediately.
    await expect(manager.settled()).resolves.toBeUndefined();
  });
});
