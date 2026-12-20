/**
 * Books and the author's destinations (process/PAVED_REMOTE_WORKFLOW.md, step
 * 5): which destinations Books lists, and how their books meet the books in
 * this browser. Pure; the cached state lives in remote-shelf.svelte.ts.
 */
import type { ExchangeRecord, RemoteBook, ShelfReach } from './contract';

export interface Destination {
  id: string;
  name: string;
}

export interface CachedShelf {
  reach: ShelfReach;
  books: RemoteBook[];
}

/**
 * The destinations Books lists. With one destination, that one. With more,
 * the author's choice (`chosen`, null until they make one), kept to the
 * destinations that still exist; nothing until they choose.
 */
export function listedDestinations(
  destinations: Destination[],
  chosen: string[] | null
): Destination[] {
  if (destinations.length === 1 && chosen === null) return destinations;
  const ids = new Set(chosen ?? []);
  return destinations.filter(d => ids.has(d.id));
}

/** A book here, as one listed destination holds it. */
export interface Presence {
  destination: Destination;
  book: RemoteBook;
  /** Later there than the copy this browser last sent there or got from there. */
  newer: boolean;
}

/** A book only on a destination: Books offers Get it. */
export interface ThereOnly {
  destination: Destination;
  book: RemoteBook;
}

export interface MergedShelf {
  /** By dc:identifier of a book here. */
  presence: Record<string, Presence[]>;
  thereOnly: ThereOnly[];
}

const time = (iso: string | undefined) => (iso ? new Date(iso).getTime() : NaN);

/**
 * Meet the listed destinations' books with this browser's identifiers. A book
 * there is newer when the exchange record has the destination's time for the
 * last send or get and the file there is later (both the destination's own
 * clock). A book on two destinations and not here is offered from each.
 */
export function mergeShelves(
  listed: Destination[],
  shelves: Record<string, CachedShelf | undefined>,
  identifiersHere: Set<string>,
  exchanges: Record<string, Record<string, ExchangeRecord>>
): MergedShelf {
  const presence: Record<string, Presence[]> = {};
  const thereOnly: ThereOnly[] = [];
  for (const destination of listed) {
    for (const book of shelves[destination.id]?.books ?? []) {
      if (book.identifier && identifiersHere.has(book.identifier)) {
        const last = exchanges[book.identifier]?.[destination.id]?.remoteModified;
        const newer = time(book.sentAt) > time(last);
        (presence[book.identifier] ??= []).push({ destination, book, newer });
      } else {
        thereOnly.push({ destination, book });
      }
    }
  }
  thereOnly.sort((a, b) => time(b.book.sentAt) - time(a.book.sentAt));
  return { presence, thereOnly };
}
