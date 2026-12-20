/**
 * The exchange record: for each book (by dc:identifier) and destination, the
 * package this browser last sent there or got from there
 * (process/PAVED_REMOTE_WORKFLOW.md, "The exchange record"). Newer there,
 * changed since you sent it, and the warning before Send replaces someone
 * else's copy are all read from it.
 *
 * Kept in the plugin's own OPFS as `exchanges.json`, beside remotes.json.
 * `remoteModified` is the destination's own time for the file, as its listing
 * reports it, so a later comparison against the same destination's listing
 * never mixes two clocks.
 */
import { writeOpfsFile } from './opfs-write.js';

const EXCHANGES_FILENAME = 'exchanges.json';

export interface Exchange {
  /** The file on the destination. */
  key: string;
  direction: 'sent' | 'got';
  /** When this browser sent or got it (this device's clock, ISO). */
  at: string;
  /** The destination's time for the file, from its listing, when known. */
  remoteModified?: string;
  /** For a send: the package's write time on this device (ms since the epoch). */
  packageModified?: number;
}

/** identifier → destination id → the last exchange. */
export type ExchangeStore = Record<string, Record<string, Exchange>>;

/** The store with one book's exchange with one destination set. Pure. */
export function withExchange(
  store: ExchangeStore,
  identifier: string,
  remoteId: string,
  exchange: Exchange,
): ExchangeStore {
  return {
    ...store,
    [identifier]: { ...store[identifier], [remoteId]: exchange },
  };
}

/** The store without any exchange with a destination. Pure. */
export function withoutDestination(
  store: ExchangeStore,
  remoteId: string,
): ExchangeStore {
  const next: ExchangeStore = {};
  for (const [identifier, byRemote] of Object.entries(store)) {
    const rest = Object.fromEntries(
      Object.entries(byRemote).filter(([id]) => id !== remoteId),
    );
    if (Object.keys(rest).length > 0) next[identifier] = rest;
  }
  return next;
}

export async function readExchanges(): Promise<ExchangeStore> {
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(EXCHANGES_FILENAME);
    const parsed: unknown = JSON.parse(await (await handle.getFile()).text());
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as ExchangeStore)
      : {};
  } catch {
    return {};
  }
}

async function writeExchanges(store: ExchangeStore): Promise<void> {
  await writeOpfsFile([EXCHANGES_FILENAME], JSON.stringify(store, null, 2));
}

/** Record that this browser sent a book's package to, or got it from, a destination. */
export async function recordExchange(
  identifier: string,
  remoteId: string,
  exchange: Exchange,
): Promise<void> {
  await writeExchanges(
    withExchange(await readExchanges(), identifier, remoteId, exchange),
  );
}

/** Forget every exchange with a destination that has been removed. */
export async function forgetDestination(remoteId: string): Promise<void> {
  await writeExchanges(withoutDestination(await readExchanges(), remoteId));
}

/** A book's exchanges, by destination id. */
export async function exchangesFor(
  identifier: string,
): Promise<Record<string, Exchange>> {
  return (await readExchanges())[identifier] ?? {};
}
