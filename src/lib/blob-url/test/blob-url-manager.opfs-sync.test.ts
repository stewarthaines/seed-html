/**
 * BlobURLManager over the REAL worker storage chain (FileStorageAPI →
 * OPFSSyncBackend → opfs-worker.js in the harness → opfs-mock): the backend
 * Safari 18 and earlier run on. A stub storage cannot catch what this guards —
 * the worker backend's getFile once stamped every File with the time of the
 * call, so each repeat reference to a file revoked the URL handed to the one
 * before it (an <img> and a portrait strip's background-image in one chapter
 * left the <img> broken).
 */

import 'opfs-mock';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetMockOPFS } from 'opfs-mock';
import { FileStorageAPI, StorageBackendFactory, OPFSSyncBackend } from '../../storage/index.js';
import { FakeOPFSWorker } from '../../storage/opfs-worker-harness.js';
import { BlobURLManager } from '../blob-url-manager.js';

vi.stubGlobal('Worker', FakeOPFSWorker);

const WS = 'ws';
const PHOTO = 'OEBPS/Images/photo.jpg';
const bytes = (n: number): ArrayBuffer => new Uint8Array(n).fill(7).buffer as ArrayBuffer;

const CHAPTER = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head><body>
<img src="../Images/photo.jpg" alt="" />
<a class="portrait" style="background-image:url('../Images/photo.jpg')" href="#p"></a>
</body></html>`;

describe('BlobURLManager on the worker backend', () => {
  let api: FileStorageAPI;
  let manager: BlobURLManager;
  let created: string[];
  let revoked: string[];

  beforeEach(async () => {
    resetMockOPFS();
    StorageBackendFactory.clearCache();
    FileStorageAPI.resetInstance();
    (StorageBackendFactory as any).cachedBackend = new OPFSSyncBackend();
    api = FileStorageAPI.getInstance();
    await api.init();
    await api.createWorkspace(WS);
    await api.writeFile(WS, PHOTO, bytes(100));

    created = [];
    revoked = [];
    let n = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:test/${++n}`;
      created.push(url);
      return url;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(url => {
      revoked.push(url);
    });

    manager = new BlobURLManager({ fileStorage: api, basePath: 'OEBPS', maxBlobURLs: 100 });
    manager.setActiveWorkspace(WS);
    manager.setDocumentPath('OEBPS/Text/chapter.xhtml');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    FileStorageAPI.resetInstance();
    StorageBackendFactory.clearCache();
  });

  it('gives an <img> and an inline background-image of one file the same live URL', async () => {
    expect(await StorageBackendFactory.create()).toBeInstanceOf(OPFSSyncBackend);

    const out = await manager.processXHTMLForPreview(CHAPTER);
    const doc = new DOMParser().parseFromString(out, 'application/xhtml+xml');
    const src = doc.querySelector('img')!.getAttribute('src');
    const style = doc.querySelector('a.portrait')!.getAttribute('style');

    expect(src).toBe('blob:test/1');
    expect(style).toContain("url('blob:test/1')");
    expect(revoked).toEqual([]);
  });

  it('keeps the URL across renders until the file is rewritten, then makes a fresh one', async () => {
    const first = await manager.createBlobURL('Images/photo.jpg');
    expect(await manager.createBlobURL('Images/photo.jpg')).toBe(first);
    expect(revoked).toEqual([]);

    // A different size makes the rewrite visible whatever the clock does.
    await api.writeFile(WS, PHOTO, bytes(120));
    const fresh = await manager.createBlobURL('Images/photo.jpg');

    expect(fresh).not.toBe(first);
    expect(revoked).toEqual([first]);
  });

  it('getFile carries the stored modification time, not the time of the call', async () => {
    const info = await api.getFileInfo(WS, PHOTO);
    const a = await api.getFile(WS, PHOTO);
    await new Promise(resolve => setTimeout(resolve, 5));
    const b = await api.getFile(WS, PHOTO);

    expect(a.lastModified).toBe(info.lastModified.getTime());
    expect(b.lastModified).toBe(a.lastModified);
  });
});
