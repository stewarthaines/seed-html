// Types for worker-build.js (plain JS so vite.config.ts can import it;
// tsconfig.node.json does not allow JS). Keep in step with worker-build.js.

/** Replace the template's include line with the relay; throws if it is not there exactly once. */
export function inlineRelay(template: string, relay: string, name?: string): string;

/** The worker source for `src/pwa/<templateName>`, relay inlined and version stamped. */
export function workerSource(root: string, templateName: string, version: string): Promise<string>;

/** What the reader's worker caches and is made of, relative to the repo root. */
export const READER_WORKER_INPUTS: string[];

/** A content hash of the reader worker's inputs, for its cache version. */
export function readerWorkerVersion(root: string): Promise<string>;
