import { describe, expect, it } from 'vitest';
import { remoteBooksFrom } from './status-report.js';
import type { ShelfBook } from './remote-status.js';
import type { S3RemoteConfig } from './types.js';

const s3: S3RemoteConfig = {
  id: 's3',
  name: 'Shelf',
  type: 's3-compatible',
  endpoint: 'https://s3.example.com',
  bucket: 'books',
  accessKeyId: 'k',
  secretAccessKey: 's',
  publicUrlBase: 'https://books.example.com',
  readerLink: 'https://read.example/?book={url}',
};

const shelfBook = (
  key: string,
  identifier: string | undefined,
  sentAt: string,
): ShelfBook => ({
  key,
  title: key,
  identifier,
  size: 1,
  sentAt,
  known: false,
  latest: false,
  inCatalog: false,
});

describe('remoteBooksFrom', () => {
  it('keeps the newest file of each book, and every file without an identifier', () => {
    const books = remoteBooksFrom(s3, [
      shelfBook('a-old.epub', 'urn:a', '2026-12-01T00:00:00Z'),
      shelfBook('a-new.epub', 'urn:a', '2026-12-10T00:00:00Z'),
      shelfBook('x.epub', undefined, '2026-12-05T00:00:00Z'),
      shelfBook('y.epub', undefined, '2026-12-04T00:00:00Z'),
    ]);
    expect(books.map((b) => b.key)).toEqual(['a-new.epub', 'x.epub', 'y.epub']);
  });

  it('carries the download and reader links', () => {
    const [book] = remoteBooksFrom(s3, [
      shelfBook('a.epub', 'urn:a', '2026-12-01T00:00:00Z'),
    ]);
    expect(book.link).toContain('a.epub');
    expect(book.readerLink).toMatch(/^https:\/\/read\.example\/\?book=/);
  });
});
