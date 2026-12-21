/**
 * A remoteStorage account as a destination: books, thumbnails and catalogs
 * are documents in one public folder, `/public/<category>/`, written with the
 * bearer token granted for the category (remotestorage-token.ts). A document
 * there can be read by anyone with its address; the folder can only be listed
 * with the token. Every function returns its failure instead of throwing, as
 * the sibling modules do; REMOTESTORAGE_AUTH_REQUIRED means the account must
 * sign in again. Protocol: draft-dejong-remotestorage; findings against 5apps
 * in process/REMOTESTORAGE_DESTINATION.md.
 */
import {
  REMOTESTORAGE_AUTH_REQUIRED,
  getToken,
  type RemoteStorageAccount,
} from './remotestorage-token.js';
import type { RemoteStorageRemoteConfig, S3Object } from './types.js';

interface RemoteStorageResult {
  success: boolean;
  url?: string;
  error?: string;
}

/** Enough of a destination to reach its folder (a form can pass one before saving). */
export type RemoteStoragePlace = RemoteStorageAccount &
  Pick<RemoteStorageRemoteConfig, 'storageRoot'>;

function folderUrl(remote: RemoteStoragePlace): string {
  const root = remote.storageRoot.replace(/\/+$/, '');
  return `${root}/public/${encodeURIComponent(remote.category)}/`;
}

/** Item names in a listing are the names as stored; a URL encodes them. */
function documentUrl(remote: RemoteStoragePlace, objectKey: string): string {
  return `${folderUrl(remote)}${encodeURIComponent(objectKey)}`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * What a failed request means. 401 is a token that has expired or been
 * revoked; 403 a token without this category's scope. A new sign-in fixes
 * both.
 */
function httpError(op: string, status: number, statusText: string): string {
  if (status === 401 || status === 403) return REMOTESTORAGE_AUTH_REQUIRED;
  if (status === 507) return `${op} failed: the storage is full (507).`;
  if (status === 413) {
    return `${op} failed: the file is too large for this storage (413).`;
  }
  return `${op} failed: ${status} ${statusText}`.trim();
}

class AuthRequired extends Error {
  constructor() {
    super(REMOTESTORAGE_AUTH_REQUIRED);
  }
}

async function authHeader(
  remote: RemoteStoragePlace,
): Promise<{ Authorization: string }> {
  const token = await getToken(remote);
  if (!token) throw new AuthRequired();
  return { Authorization: `Bearer ${token}` };
}

interface PutResponse {
  ok: boolean;
  status: number;
  statusText: string;
}

/** PUT via XHR so upload progress can be reported. */
function xhrPut(
  url: string,
  headers: Record<string, string>,
  blob: Blob,
  onProgress: (percent: number) => void,
): Promise<PutResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.onload = () =>
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        status: xhr.status,
        statusText: xhr.statusText,
      });
    xhr.onerror = () => reject(new Error('XHR network error'));
    xhr.send(blob);
  });
}

/**
 * Write a document into the folder; the server creates the folder on first
 * use. The Content-Type is always sent: the server keeps it and serves it
 * back to readers.
 */
export async function uploadToRemoteStorage(
  remote: RemoteStorageRemoteConfig,
  objectKey: string,
  blob: Blob,
  contentType = 'application/epub+zip',
  onProgress?: (percent: number) => void,
): Promise<RemoteStorageResult> {
  const url = documentUrl(remote, objectKey);
  try {
    const headers = { ...(await authHeader(remote)), 'Content-Type': contentType };
    const response: PutResponse = onProgress
      ? await xhrPut(url, headers, blob, onProgress)
      : await fetch(url, { method: 'PUT', headers, body: blob });
    if (!response.ok) {
      return {
        success: false,
        error: httpError('Upload', response.status, response.statusText),
      };
    }
    return { success: true, url };
  } catch (error) {
    return { success: false, error: errorText(error) };
  }
}

export async function uploadTextToRemoteStorage(
  remote: RemoteStorageRemoteConfig,
  objectKey: string,
  text: string,
  contentType = 'text/xml; charset=utf-8',
): Promise<RemoteStorageResult> {
  return uploadToRemoteStorage(
    remote,
    objectKey,
    new Blob([text], { type: contentType }),
    contentType,
  );
}

interface ListingItem {
  'Content-Length'?: unknown;
  'Last-Modified'?: unknown;
  ETag?: unknown;
}

/**
 * The documents directly inside a folder, from its JSON-LD listing
 * (`{"@context": …, "items": {name: {ETag, Content-Length, Last-Modified}}}`).
 * Sub-folders (names ending in `/`) are left out. Last-Modified is an HTTP
 * date, given back as ISO; it is '' where the server does not list it, which
 * the draft allows.
 */
export function parseFolderListing(json: unknown): S3Object[] {
  const items =
    json && typeof json === 'object' && 'items' in json
      ? (json as { items: unknown }).items
      : null;
  if (!items || typeof items !== 'object') return [];
  const objects: S3Object[] = [];
  for (const [key, raw] of Object.entries(items as Record<string, unknown>)) {
    if (!key || key.endsWith('/') || !raw || typeof raw !== 'object') continue;
    const item = raw as ListingItem;
    const modified = Date.parse(String(item['Last-Modified'] ?? ''));
    const size = Number(item['Content-Length']);
    objects.push({
      key,
      size: Number.isFinite(size) ? size : 0,
      lastModified: Number.isFinite(modified)
        ? new Date(modified).toISOString()
        : '',
      ...(typeof item.ETag === 'string' && { etag: item.ETag }),
    });
  }
  return objects;
}

export async function listRemoteStorageFiles(
  remote: RemoteStoragePlace,
): Promise<{ objects: S3Object[]; error?: string }> {
  try {
    const response = await fetch(folderUrl(remote), {
      headers: await authHeader(remote),
      cache: 'no-store',
    });
    // Nothing written yet: the first send creates the folder.
    if (response.status === 404) return { objects: [] };
    if (!response.ok) {
      return {
        objects: [],
        error: httpError('List', response.status, response.statusText),
      };
    }
    return { objects: parseFolderListing(await response.json()) };
  } catch (error) {
    return { objects: [], error: errorText(error) };
  }
}

export async function deleteRemoteStorageFile(
  remote: RemoteStorageRemoteConfig,
  objectKey: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    const response = await fetch(documentUrl(remote, objectKey), {
      method: 'DELETE',
      headers: await authHeader(remote),
    });
    if (response.ok || response.status === 404) return { success: true };
    return {
      success: false,
      error: httpError('Delete', response.status, response.statusText),
    };
  } catch (error) {
    return { success: false, error: errorText(error) };
  }
}

/** A document's own address is its public link: the folder is public. */
export function getRemoteStoragePublicUrl(
  remote: RemoteStorageRemoteConfig,
  objectKey: string,
): string {
  return documentUrl(remote, objectKey);
}

async function getDocument(
  remote: RemoteStorageRemoteConfig,
  objectKey: string,
): Promise<Response | null> {
  const response = await fetch(documentUrl(remote, objectKey), {
    headers: await authHeader(remote),
    // Revalidate so a just-rewritten catalog reads back fresh.
    cache: 'no-cache',
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(httpError('Get', response.status, response.statusText));
  }
  return response;
}

/** A document's text (the existing catalog). Null when it is not there. */
export async function getRemoteStorageText(
  remote: RemoteStorageRemoteConfig,
  objectKey: string,
): Promise<string | null> {
  const response = await getDocument(remote, objectKey);
  return response ? response.text() : null;
}

/** A document's bytes (an EPUB to import). Null when it is not there. */
export async function getRemoteStorageBlob(
  remote: RemoteStorageRemoteConfig,
  objectKey: string,
): Promise<Blob | null> {
  const response = await getDocument(remote, objectKey);
  return response ? response.blob() : null;
}
