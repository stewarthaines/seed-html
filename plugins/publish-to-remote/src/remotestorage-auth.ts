/**
 * Finding a remoteStorage account and signing in to it
 * (process/REMOTESTORAGE_DESTINATION.md, step 2).
 *
 * WebFinger on the user address gives the storage root and the OAuth
 * authorization URL. Sign-in is the implicit grant in a popup: the client id
 * is this origin, the scope one category read-write, and the provider returns
 * a bearer token in the fragment of the plugin page, which App.svelte relays
 * back (oauth-channel.ts). There is no refresh token: when the server refuses
 * the token, the author signs in again. The token is kept by
 * remotestorage-token.ts.
 */
import { awaitCallback, redirectUri } from './oauth-channel.js';
import { requireProviderAddress, isProviderAddress } from './provider-address.js';
import { saveToken } from './remotestorage-token.js';
import type { RemoteStorageRemoteConfig } from './types.js';

const POPUP_FEATURES = 'popup,width=520,height=720';

/**
 * The one category SEED.html asks for: its books, thumbnails and catalogs
 * live under /public/seedhtml/, apart from other apps' data
 * (process/REMOTESTORAGE_DESTINATION.md).
 */
export const SEEDHTML_CATEGORY = 'seedhtml';

/** The link relations a remoteStorage server may announce, newest first. */
const STORAGE_RELS = [
  'http://tools.ietf.org/id/draft-dejong-remotestorage',
  'remotestorage',
];
/** The link properties naming the authorization URL, newest first. */
const AUTH_PROPS = ['http://tools.ietf.org/html/rfc6749#section-4.2', 'auth-endpoint'];

/** What a destination needs from discovery. */
export type RemoteStorageAccountInfo = Pick<
  RemoteStorageRemoteConfig,
  'address' | 'storageRoot' | 'authUrl'
>;

interface JrdLink {
  rel?: unknown;
  href?: unknown;
  properties?: Record<string, unknown> | null;
}

/** `name@host`, trimmed; null when it is not an address. */
export function parseAddress(input: string): { address: string; host: string } | null {
  const address = input.trim().replace(/^acct:/i, '');
  const match = /^[^@\s/]+@([^@\s/]+)$/.exec(address);
  return match ? { address, host: match[1] } : null;
}

/**
 * The storage root and authorization URL from a WebFinger answer, or null
 * when it names no remoteStorage server, or one without an OAuth endpoint, or
 * an address of either that is not https.
 */
export function parseWebFinger(
  jrd: unknown,
): Pick<RemoteStorageAccountInfo, 'storageRoot' | 'authUrl'> | null {
  const links =
    jrd && typeof jrd === 'object' && Array.isArray((jrd as { links?: unknown }).links)
      ? ((jrd as { links: JrdLink[] }).links)
      : [];
  for (const rel of STORAGE_RELS) {
    const link = links.find((l) => l?.rel === rel && typeof l.href === 'string');
    if (!link) continue;
    const authUrl = AUTH_PROPS.map((p) => link.properties?.[p]).find(
      (v): v is string => typeof v === 'string' && v.length > 0,
    );
    if (!isProviderAddress(authUrl) || !isProviderAddress(link.href)) return null;
    return { storageRoot: link.href.replace(/\/+$/, ''), authUrl };
  }
  return null;
}

/** Find the account's server. Throws a sentence to show when it cannot. */
export async function discover(input: string): Promise<RemoteStorageAccountInfo> {
  const parsed = parseAddress(input);
  if (!parsed) throw new Error('Enter an address like name@example.com.');
  const url = new URL(`https://${parsed.host}/.well-known/webfinger`);
  url.searchParams.set('resource', `acct:${parsed.address}`);
  let jrd: unknown;
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/jrd+json, application/json' },
    });
    if (!response.ok) throw new Error(String(response.status));
    jrd = await response.json();
  } catch {
    throw new Error(`No remoteStorage account was found for ${parsed.address}.`);
  }
  const found = parseWebFinger(jrd);
  if (!found) {
    throw new Error(`${parsed.host} does not offer remoteStorage for ${parsed.address}.`);
  }
  return { address: parsed.address, ...found };
}

/** The authorization URL the popup opens. */
export function authorizationUrl(authUrl: string, category: string, state: string): string {
  const url = requireProviderAddress(authUrl);
  url.searchParams.set('redirect_uri', redirectUri());
  url.searchParams.set('client_id', window.location.origin);
  url.searchParams.set('scope', `${category}:rw`);
  url.searchParams.set('response_type', 'token');
  url.searchParams.set('state', state);
  return url.href;
}

const randomState = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

/**
 * Find the account and sign in to it for one category, in a popup. Call it
 * straight from a click: the popup is opened before anything is awaited, or
 * Safari blocks it. The token is saved; the account's details come back for
 * the destination. Pass `known` (a saved destination's details) to sign in
 * again without asking WebFinger.
 */
export function signInWithRemoteStorage(
  address: string,
  category: string,
  known?: RemoteStorageAccountInfo,
): Promise<RemoteStorageAccountInfo> {
  const popup = window.open('about:blank', 'remotestorage_auth', POPUP_FEATURES);
  if (!popup) return Promise.reject(new Error('The sign-in window was blocked.'));
  return completeSignIn(address, category, popup, known).catch((error) => {
    if (!popup.closed) popup.close();
    throw error;
  });
}

async function completeSignIn(
  address: string,
  category: string,
  popup: Window,
  known?: RemoteStorageAccountInfo,
): Promise<RemoteStorageAccountInfo> {
  const account = known ?? (await discover(address));
  const state = randomState();
  popup.location.href = authorizationUrl(account.authUrl, category, state);
  const { accessToken } = await awaitCallback(state, popup);
  if (!accessToken) throw new Error('The server did not grant access.');
  await saveToken({ address: account.address, category }, accessToken);
  return account;
}
