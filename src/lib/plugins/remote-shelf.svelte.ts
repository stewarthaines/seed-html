/**
 * What the publish plugin last reported about the author's destinations,
 * cached in localStorage so Books shows it at once and refreshes it when the
 * plugin's `status` surface answers (process/PAVED_REMOTE_WORKFLOW.md, step
 * 5). Module state: Books writes it, and the editor's Share dot will read it.
 */
import { persisted, asJSON } from '../state/persisted.svelte.js';
import type {
  ExchangeRecord,
  GotBookMessage,
  RemoteShelfMessage,
  RemoteStatusMessage,
} from './contract';
import type { CachedShelf, Destination } from './remote-books';

const destinations = persisted<Destination[]>('remoteDestinations', [], asJSON());
const exchanges = persisted<Record<string, Record<string, ExchangeRecord>>>(
  'remoteExchanges',
  {},
  asJSON()
);
const shelves = persisted<Record<string, CachedShelf>>('remoteShelves', {}, asJSON());
/** Books' choice of destinations, once there is more than one; null until made. */
const chosen = persisted<string[] | null>('booksDestinations', null, asJSON());

export const remoteShelf = {
  get destinations() {
    return destinations.current;
  },
  get exchanges() {
    return exchanges.current;
  },
  get shelves() {
    return shelves.current;
  },
  get chosen() {
    return chosen.current;
  },
  set chosen(ids: string[] | null) {
    chosen.current = ids;
  },
};

export function applyRemoteStatus(message: RemoteStatusMessage): void {
  destinations.current = message.destinations.map(({ id, name }) => ({ id, name }));
  exchanges.current = message.exchanges;
  // Forget the shelves of destinations that are gone.
  const ids = new Set(message.destinations.map(d => d.id));
  shelves.current = Object.fromEntries(
    Object.entries(shelves.current).filter(([id]) => ids.has(id))
  );
}

export function applyRemoteShelf(message: RemoteShelfMessage): void {
  const previous = shelves.current[message.remoteId];
  // An unreachable destination keeps its last known books.
  const books = message.reach === 'ok' ? message.books : (previous?.books ?? []);
  shelves.current = { ...shelves.current, [message.remoteId]: { reach: message.reach, books } };
}

// Get it: requests waiting for the plugin's `got-book`.
const pendingGets = new Map<string, (message: GotBookMessage) => void>();

export function awaitGotBook(requestId: string): Promise<GotBookMessage> {
  return new Promise(resolve => pendingGets.set(requestId, resolve));
}

export function applyGotBook(message: GotBookMessage): void {
  pendingGets.get(message.requestId)?.(message);
  pendingGets.delete(message.requestId);
}
