import { describe, expect, it } from 'vitest';
import { listedDestinations, mergeShelves } from './remote-books';
import type { RemoteBook } from './contract';

const gorani = { id: 'g', name: 'Gorani' };
const shelf = { id: 's', name: 'Shelf' };

const book = (identifier: string | undefined, sentAt: string, key = `${identifier}.epub`) =>
  ({ key, identifier, title: key, sentAt }) as RemoteBook;

describe('listedDestinations', () => {
  it('lists the only destination without a choice', () => {
    expect(listedDestinations([gorani], null)).toEqual([gorani]);
  });

  it('lists nothing of several until the author chooses', () => {
    expect(listedDestinations([gorani, shelf], null)).toEqual([]);
    expect(listedDestinations([gorani, shelf], ['s'])).toEqual([shelf]);
  });

  it('drops a chosen destination that no longer exists', () => {
    expect(listedDestinations([gorani], ['s'])).toEqual([]);
  });
});

describe('mergeShelves', () => {
  it('marks a book here, newer when later than the last exchange', () => {
    const merged = mergeShelves(
      [gorani],
      { g: { reach: 'ok', books: [book('urn:a', '2026-12-20T10:00:00Z')] } },
      new Set(['urn:a']),
      { 'urn:a': { g: { key: 'a.epub', direction: 'sent', at: 'x', remoteModified: '2026-12-19T10:00:00Z' } } }
    );
    expect(merged.presence['urn:a']).toEqual([
      { destination: gorani, book: book('urn:a', '2026-12-20T10:00:00Z'), newer: true },
    ]);
    expect(merged.thereOnly).toEqual([]);
  });

  it('is not newer without a destination time in the record', () => {
    const merged = mergeShelves(
      [gorani],
      { g: { reach: 'ok', books: [book('urn:a', '2026-12-20T10:00:00Z')] } },
      new Set(['urn:a']),
      {}
    );
    expect(merged.presence['urn:a'][0].newer).toBe(false);
  });

  it('offers books not here, newest first, including ones without an identifier', () => {
    const merged = mergeShelves(
      [gorani, shelf],
      {
        g: { reach: 'ok', books: [book('urn:b', '2026-12-01T00:00:00Z')] },
        s: { reach: 'ok', books: [book(undefined, '2026-12-10T00:00:00Z', 'loose.epub')] },
      },
      new Set(),
      {}
    );
    expect(merged.thereOnly.map(t => t.book.key)).toEqual(['loose.epub', 'urn:b.epub']);
  });
});
