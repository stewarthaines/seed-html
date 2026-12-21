import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  REMOTESTORAGE_AUTH_REQUIRED,
  forgetToken,
  getToken,
  saveToken,
  setTokenStore,
  type TokenStore,
} from './remotestorage-token.js';
import {
  deleteRemoteStorageFile,
  getRemoteStorageBlob,
  getRemoteStoragePublicUrl,
  getRemoteStorageText,
  listRemoteStorageFiles,
  parseFolderListing,
  uploadTextToRemoteStorage,
  uploadToRemoteStorage,
} from './remotestorage-upload.js';
import type { RemoteStorageRemoteConfig } from './types.js';

const remote: RemoteStorageRemoteConfig = {
  id: '1',
  name: '5apps',
  type: 'remotestorage',
  address: 'author@5apps.com',
  storageRoot: 'https://storage.5apps.com/author',
  authUrl: 'https://5apps.com/rs/oauth/author',
  category: 'seedhtml',
};
const FOLDER = 'https://storage.5apps.com/author/public/seedhtml/';

// As 5apps answered the spike's folder listing, 2026-12-21.
const LISTING = {
  '@context': 'http://remotestorage.io/spec/folder-description',
  items: {
    'test.epub': {
      'Content-Type': 'application/epub+zip',
      ETag: 'dfa03a006c37d049ce053d5dfc525d98',
      'Content-Length': 530090,
      'Last-Modified': 'Sun, 20 Dec 2026 23:18:39 GMT',
    },
    'shelf/': { ETag: '13240d070732262773ff1cb9f9759f33' },
    'My Book.epub': { ETag: 'abc', 'Content-Length': 51 },
  },
};

function memoryStore(): TokenStore {
  const map = new Map<string, string>();
  return {
    get: async (k) => map.get(k),
    put: async (k, v) => void map.set(k, v),
    delete: async (k) => void map.delete(k),
  };
}

const fetchMock = vi.fn();

beforeEach(async () => {
  setTokenStore(memoryStore());
  await saveToken(remote, 'tok');
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  setTokenStore(null);
});

const respond = (status: number, body: BodyInit | null = null, init: ResponseInit = {}) =>
  new Response(status === 204 ? null : body, { status, ...init });

describe('token store', () => {
  it('keys a token by address and category', async () => {
    expect(await getToken({ address: 'AUTHOR@5apps.com', category: 'seedhtml' })).toBe('tok');
    expect(await getToken({ address: 'author@5apps.com', category: 'books' })).toBeUndefined();
    await forgetToken(remote);
    expect(await getToken(remote)).toBeUndefined();
  });
});

describe('parseFolderListing', () => {
  it('reads documents, skips sub-folders and gives ISO dates', () => {
    expect(parseFolderListing(LISTING)).toEqual([
      {
        key: 'test.epub',
        size: 530090,
        lastModified: '2026-12-20T23:18:39.000Z',
        etag: 'dfa03a006c37d049ce053d5dfc525d98',
      },
      { key: 'My Book.epub', size: 51, lastModified: '', etag: 'abc' },
    ]);
  });

  it('gives nothing for a body without items', () => {
    expect(parseFolderListing({})).toEqual([]);
    expect(parseFolderListing(null)).toEqual([]);
  });
});

describe('listRemoteStorageFiles', () => {
  it('lists the public folder with the token', async () => {
    fetchMock.mockResolvedValue(respond(200, JSON.stringify(LISTING)));
    const result = await listRemoteStorageFiles(remote);
    expect(result.error).toBeUndefined();
    expect(result.objects.map((o) => o.key)).toEqual(['test.epub', 'My Book.epub']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(FOLDER);
    expect(init.headers).toEqual({ Authorization: 'Bearer tok' });
  });

  it('treats a folder not yet written as empty', async () => {
    fetchMock.mockResolvedValue(respond(404));
    expect(await listRemoteStorageFiles(remote)).toEqual({ objects: [] });
  });

  it('asks for a sign-in on 401 and 403, and without a token', async () => {
    fetchMock.mockResolvedValue(respond(401));
    expect((await listRemoteStorageFiles(remote)).error).toBe(REMOTESTORAGE_AUTH_REQUIRED);
    fetchMock.mockResolvedValue(respond(403));
    expect((await listRemoteStorageFiles(remote)).error).toBe(REMOTESTORAGE_AUTH_REQUIRED);
    await forgetToken(remote);
    fetchMock.mockClear();
    expect((await listRemoteStorageFiles(remote)).error).toBe(REMOTESTORAGE_AUTH_REQUIRED);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('uploadToRemoteStorage', () => {
  it('PUTs with the token and the content type, and gives the public URL', async () => {
    fetchMock.mockResolvedValue(respond(201));
    const result = await uploadToRemoteStorage(remote, 'My Book.epub', new Blob(['x']));
    expect(result).toEqual({ success: true, url: `${FOLDER}My%20Book.epub` });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${FOLDER}My%20Book.epub`);
    expect(init.method).toBe('PUT');
    expect(init.headers).toEqual({
      Authorization: 'Bearer tok',
      'Content-Type': 'application/epub+zip',
    });
  });

  it('says plainly when the storage is full or the file too large', async () => {
    fetchMock.mockResolvedValue(respond(507));
    expect((await uploadToRemoteStorage(remote, 'a.epub', new Blob(['x']))).error).toMatch(
      /storage is full/,
    );
    fetchMock.mockResolvedValue(respond(413));
    expect((await uploadToRemoteStorage(remote, 'a.epub', new Blob(['x']))).error).toMatch(
      /too large/,
    );
  });

  it('asks for a sign-in on 401', async () => {
    fetchMock.mockResolvedValue(respond(401));
    expect((await uploadToRemoteStorage(remote, 'a.epub', new Blob(['x']))).error).toBe(
      REMOTESTORAGE_AUTH_REQUIRED,
    );
  });

  it('reports progress through XHR when asked', async () => {
    const sent: { method: string; url: string; headers: Record<string, string> }[] = [];
    class FakeXhr {
      upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
      onload?: () => void;
      onerror?: () => void;
      status = 0;
      statusText = '';
      private req = { method: '', url: '', headers: {} as Record<string, string> };
      open(method: string, url: string) {
        this.req.method = method;
        this.req.url = url;
      }
      setRequestHeader(k: string, v: string) {
        this.req.headers[k] = v;
      }
      send() {
        sent.push(this.req);
        this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
        this.status = 201;
        this.onload?.();
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const progress: number[] = [];
    const result = await uploadToRemoteStorage(remote, 'a.epub', new Blob(['x']), undefined, (p) =>
      progress.push(p),
    );
    expect(result.success).toBe(true);
    expect(progress).toEqual([50]);
    expect(sent[0]).toEqual({
      method: 'PUT',
      url: `${FOLDER}a.epub`,
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/epub+zip' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('writes text with its content type', async () => {
    fetchMock.mockResolvedValue(respond(200));
    await uploadTextToRemoteStorage(remote, 'catalog.json', '{}', 'application/opds+json');
    expect(fetchMock.mock.calls[0][1].headers['Content-Type']).toBe('application/opds+json');
  });
});

describe('reading and deleting', () => {
  it('reads text and bytes, null when missing', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, '<feed/>'));
    expect(await getRemoteStorageText(remote, 'catalog.xml')).toBe('<feed/>');
    fetchMock.mockResolvedValueOnce(respond(404));
    expect(await getRemoteStorageText(remote, 'catalog.xml')).toBeNull();
    fetchMock.mockResolvedValueOnce(respond(200, 'bytes'));
    expect(await (await getRemoteStorageBlob(remote, 'a.epub'))?.text()).toBe('bytes');
  });

  it('throws the sign-in sentinel from a read on 401', async () => {
    fetchMock.mockResolvedValueOnce(respond(401));
    await expect(getRemoteStorageText(remote, 'catalog.xml')).rejects.toThrow(
      REMOTESTORAGE_AUTH_REQUIRED,
    );
  });

  it('deletes, counting a missing file as gone', async () => {
    fetchMock.mockResolvedValueOnce(respond(204));
    expect(await deleteRemoteStorageFile(remote, 'a.epub')).toEqual({ success: true });
    fetchMock.mockResolvedValueOnce(respond(404));
    expect(await deleteRemoteStorageFile(remote, 'a.epub')).toEqual({ success: true });
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
  });

  it('builds the public URL under /public/<category>/', () => {
    expect(getRemoteStoragePublicUrl({ ...remote, storageRoot: `${remote.storageRoot}/` }, 'a b.epub')).toBe(
      `${FOLDER}a%20b.epub`,
    );
  });
});
