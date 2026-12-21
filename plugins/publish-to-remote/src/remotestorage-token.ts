/**
 * Where a remoteStorage destination's bearer token is kept: the plugin's
 * IndexedDB, keyed by the account address and the category the token was
 * granted for, so a token for one category is never sent for another. The
 * token stays out of remotes.json, as Solid's sign-in does.
 */
import type { RemoteStorageRemoteConfig } from './types.js';

/** The ops' answer when there is no token, or the server refused it. */
export const REMOTESTORAGE_AUTH_REQUIRED = 'REMOTESTORAGE_AUTH_REQUIRED';

/** Enough of a destination to find its token. */
export type RemoteStorageAccount = Pick<
  RemoteStorageRemoteConfig,
  'address' | 'category'
>;

export interface TokenStore {
  get(key: string): Promise<string | undefined>;
  put(key: string, token: string): Promise<void>;
  delete(key: string): Promise<void>;
}

function indexedDbStore(): TokenStore {
  let opened: Promise<IDBDatabase> | null = null;
  const db = () =>
    (opened ??= new Promise((resolve, reject) => {
      const req = indexedDB.open('seedhtml-remotestorage', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('tokens');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const run = async <T>(
    mode: IDBTransactionMode,
    op: (store: IDBObjectStore) => IDBRequest,
  ): Promise<T> => {
    const tx = (await db()).transaction('tokens', mode);
    const req = op(tx.objectStore('tokens'));
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = () => reject(tx.error);
    });
  };
  return {
    get: (key) => run('readonly', (s) => s.get(key)),
    put: async (key, token) => {
      await run('readwrite', (s) => s.put(token, key));
    },
    delete: async (key) => {
      await run('readwrite', (s) => s.delete(key));
    },
  };
}

let store: TokenStore | null = null;
const getStore = () => (store ??= indexedDbStore());

/** Tests swap in an in-memory store. */
export function setTokenStore(next: TokenStore | null): void {
  store = next;
}

const tokenKey = (account: RemoteStorageAccount) =>
  `${account.address.toLowerCase()} ${account.category}`;

export function getToken(
  account: RemoteStorageAccount,
): Promise<string | undefined> {
  return getStore().get(tokenKey(account));
}

export function saveToken(
  account: RemoteStorageAccount,
  token: string,
): Promise<void> {
  return getStore().put(tokenKey(account), token);
}

/** Forget the token here. The protocol has no way to revoke it on the server. */
export function forgetToken(account: RemoteStorageAccount): Promise<void> {
  return getStore().delete(tokenKey(account));
}
