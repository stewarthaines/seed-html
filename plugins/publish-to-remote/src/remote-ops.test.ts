import { describe, it, expect, vi } from 'vitest';
import { acquisitionUrl } from './opds.js';
import {
  uploadFile,
  listFiles,
  deleteFile,
  getPublicUrl,
  uploadTextFile,
} from './remote-ops.js';
import type {
  RemoteStorageRemoteConfig,
  S3RemoteConfig,
  WebDAVRemoteConfig,
} from './types.js';

vi.mock('./s3-upload.js', () => ({
  uploadToS3: vi.fn().mockResolvedValue({ success: true }),
  listObjects: vi.fn().mockResolvedValue({ objects: [] }),
  deleteObject: vi.fn().mockResolvedValue({ success: true }),
  getPublicUrl: vi.fn().mockReturnValue('https://s3.example.com/bucket/key'),
  uploadText: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('./webdav-upload.js', () => ({
  uploadToWebDAV: vi.fn().mockResolvedValue({ success: true }),
  listWebDAVFiles: vi.fn().mockResolvedValue({ objects: [] }),
  deleteWebDAVFile: vi.fn().mockResolvedValue({ success: true }),
  getWebDAVPublicUrl: vi
    .fn()
    .mockReturnValue('https://dav.example.com/books/book.epub'),
  uploadTextToWebDAV: vi.fn().mockResolvedValue({ success: true }),
}));

import {
  uploadToS3,
  listObjects,
  deleteObject,
  getPublicUrl as getS3PublicUrl,
  uploadText,
} from './s3-upload.js';
import {
  uploadToWebDAV,
  listWebDAVFiles,
  deleteWebDAVFile,
  getWebDAVPublicUrl,
  uploadTextToWebDAV,
} from './webdav-upload.js';

const s3Config: S3RemoteConfig = {
  id: '1',
  name: 'S3',
  type: 's3-compatible',
  endpoint: 'https://s3.example.com',
  bucket: 'bucket',
  accessKeyId: 'KEY',
  secretAccessKey: 'SECRET',
};

const webdavConfig: WebDAVRemoteConfig = {
  id: '4',
  name: 'WebDAV',
  type: 'webdav',
  url: 'https://dav.example.com/books',
  username: 'user',
  password: 'pass',
};

const blob = new Blob(['data']);

describe('uploadFile', () => {
  it('routes to S3 for s3-compatible', async () => {
    await uploadFile(s3Config, 'book.epub', blob, 'application/epub+zip');
    expect(vi.mocked(uploadToS3)).toHaveBeenCalledWith(
      s3Config,
      'book.epub',
      blob,
      'application/epub+zip',
      undefined,
    );
  });

  it('routes to WebDAV for webdav', async () => {
    await uploadFile(webdavConfig, 'book.epub', blob);
    expect(vi.mocked(uploadToWebDAV)).toHaveBeenCalledWith(
      webdavConfig,
      'book.epub',
      blob,
      undefined,
      undefined,
    );
  });

  it('returns error for unknown remote type', async () => {
    const unknown = { type: 'unknown' } as unknown as S3RemoteConfig;
    const result = await uploadFile(unknown, 'book.epub', blob);
    expect(result.success).toBe(false);
    expect(result.error).toContain('Unknown remote type');
  });
});

describe('listFiles', () => {
  it('routes to S3 for s3-compatible', async () => {
    await listFiles(s3Config);
    expect(vi.mocked(listObjects)).toHaveBeenCalledWith(s3Config);
  });

  it('routes to WebDAV for webdav', async () => {
    await listFiles(webdavConfig);
    expect(vi.mocked(listWebDAVFiles)).toHaveBeenCalledWith(webdavConfig);
  });

  it('returns error for unknown remote type', async () => {
    const unknown = { type: 'unknown' } as unknown as S3RemoteConfig;
    const result = await listFiles(unknown);
    expect(result.objects).toHaveLength(0);
    expect(result.error).toContain('Unknown remote type');
  });
});

describe('deleteFile', () => {
  it('routes to S3 for s3-compatible', async () => {
    await deleteFile(s3Config, 'book.epub');
    expect(vi.mocked(deleteObject)).toHaveBeenCalledWith(s3Config, 'book.epub');
  });

  it('routes to WebDAV for webdav', async () => {
    await deleteFile(webdavConfig, 'book.epub');
    expect(vi.mocked(deleteWebDAVFile)).toHaveBeenCalledWith(
      webdavConfig,
      'book.epub',
    );
  });

  it('returns error for unknown remote type', async () => {
    const unknown = { type: 'unknown' } as unknown as S3RemoteConfig;
    const result = await deleteFile(unknown, 'book.epub');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Unknown remote type');
  });
});

describe('getPublicUrl', () => {
  it('routes to S3 for s3-compatible', () => {
    getPublicUrl(s3Config, 'book.epub');
    expect(vi.mocked(getS3PublicUrl)).toHaveBeenCalledWith(
      s3Config,
      'book.epub',
    );
  });

  it('routes to WebDAV for webdav', () => {
    getPublicUrl(webdavConfig, 'book.epub');
    expect(vi.mocked(getWebDAVPublicUrl)).toHaveBeenCalledWith(
      webdavConfig,
      'book.epub',
    );
  });
});

describe('uploadTextFile', () => {
  it('routes to S3 for s3-compatible', async () => {
    await uploadTextFile(s3Config, 'catalog.xml', '<xml/>');
    expect(vi.mocked(uploadText)).toHaveBeenCalledWith(
      s3Config,
      'catalog.xml',
      '<xml/>',
      undefined,
    );
  });

  it('routes to WebDAV for webdav', async () => {
    await uploadTextFile(webdavConfig, 'catalog.xml', '<xml/>');
    expect(vi.mocked(uploadTextToWebDAV)).toHaveBeenCalledWith(
      webdavConfig,
      'catalog.xml',
      '<xml/>',
      undefined,
    );
  });
});

describe('a remoteStorage destination', () => {
  const rs: RemoteStorageRemoteConfig = {
    id: 'rs',
    name: '5apps',
    type: 'remotestorage',
    address: 'author@5apps.com',
    storageRoot: 'https://storage.5apps.com/author',
    authUrl: 'https://5apps.com/rs/oauth/author',
    category: 'seedhtml',
  };

  it('links a file and a feed entry under its public folder', () => {
    const url = 'https://storage.5apps.com/author/public/seedhtml/My%20Book.epub';
    expect(getPublicUrl(rs, 'My Book.epub')).toBe(url);
    expect(
      acquisitionUrl(rs, { key: 'My Book.epub', size: 1, lastModified: '' }),
    ).toBe(url);
  });
});
