/**
 * Test-file hygiene for the unit suite, which runs files in a shared
 * environment (`isolate: false` in vitest.config.unit.ts) because a fresh
 * DOM per file cost most of validate's time. Whatever a file changes on the
 * globals, the timers, the mocks or the module cache is put back when it
 * finishes, so the next file starts as if it were alone.
 *
 * A file that still leaks into its neighbours is fixed in the file, or as a
 * last resort given a project of its own with `isolate: true`; a workaround
 * for one file does not belong here.
 */
import { afterAll, vi } from 'vitest';

type Snapshot = { target: object; descriptors: PropertyDescriptorMap };

// The objects tests most often patch in place, as the environment first had
// them. Vitest evaluates this file again before every test file, so the
// snapshot is kept on the global and taken once per environment: retaken per
// file, anything a restore missed would become the next file's baseline. A
// new environment (another project's DOM) has another document, and gets its
// own snapshot.
const SNAPSHOT_KEY = Symbol.for('seed-html.test.shared-environment');
const store = globalThis as typeof globalThis & {
  [SNAPSHOT_KEY]?: { document: unknown; snapshots: Snapshot[] };
};
const taken = store[SNAPSHOT_KEY];
if (!taken || taken.document !== globalThis.document) {
  store[SNAPSHOT_KEY] = {
    document: globalThis.document,
    snapshots: (
      [
        globalThis,
        globalThis.navigator,
        globalThis.window,
        globalThis.document,
        // Static members such as URL.createObjectURL, which many tests replace.
        globalThis.URL,
        globalThis.console,
      ] as (object | undefined)[]
    )
      .filter((target): target is object => target !== undefined)
      .map(target => ({ target, descriptors: Object.getOwnPropertyDescriptors(target) })),
  };
}
const snapshots = store[SNAPSHOT_KEY]!.snapshots;

function restore(target: object, descriptors: PropertyDescriptorMap): void {
  for (const key of Reflect.ownKeys(target)) {
    if (key === SNAPSHOT_KEY || Object.prototype.hasOwnProperty.call(descriptors, key)) continue;
    try {
      Reflect.deleteProperty(target, key);
    } catch {
      // A non-configurable property a test added stays; nothing to undo.
    }
  }
  for (const key of Reflect.ownKeys(descriptors)) {
    const original = (descriptors as Record<string | symbol, PropertyDescriptor>)[key];
    const current = Object.getOwnPropertyDescriptor(target, key);
    if (current && sameDescriptor(current, original)) continue;
    try {
      Object.defineProperty(target, key, original);
    } catch {
      // Non-configurable: it cannot have been replaced either.
    }
  }
}

function sameDescriptor(a: PropertyDescriptor, b: PropertyDescriptor): boolean {
  return a.value === b.value && a.get === b.get && a.set === b.set;
}

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const { target, descriptors } of snapshots) restore(target, descriptors);
  globalThis.localStorage?.clear();
  if (globalThis.document) {
    globalThis.document.body.innerHTML = '';
    globalThis.document.documentElement.className = '';
  }
  globalThis.sessionStorage?.clear();
  // Module singletons (stores, caches, registries) start fresh in the next file.
  vi.resetModules();
});
