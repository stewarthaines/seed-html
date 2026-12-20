/**
 * What the `status` surface reports to Books about one destination: its
 * books, the newest file of each (process/PAVED_REMOTE_WORKFLOW.md, step 5).
 */
import type { ShelfBook } from './remote-status.js';
import {
  publicLinkFor,
  readerLinkFor,
  readerLinkTemplate,
} from './share-links.js';
import type { RemoteBook, RemoteConfig } from './types.js';

/**
 * One entry per book: the newest file of each identifier, and every file
 * without one (it cannot be matched, but it can still be got).
 */
export function remoteBooksFrom(
  remote: RemoteConfig,
  onDestination: ShelfBook[],
): RemoteBook[] {
  const newestFirst = [...onDestination].sort(
    (a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime(),
  );
  const seen = new Set<string>();
  const template = readerLinkTemplate(remote);
  const books: RemoteBook[] = [];
  for (const shelfBook of newestFirst) {
    if (shelfBook.identifier) {
      if (seen.has(shelfBook.identifier)) continue;
      seen.add(shelfBook.identifier);
    }
    const link = publicLinkFor(remote, shelfBook.key);
    books.push({
      key: shelfBook.key,
      identifier: shelfBook.identifier,
      title: shelfBook.title,
      sentAt: shelfBook.sentAt,
      ...(shelfBook.thumbnailUrl && { coverUrl: shelfBook.thumbnailUrl }),
      ...(link && { link }),
      ...(link && template && { readerLink: readerLinkFor(template, link) }),
    });
  }
  return books;
}
