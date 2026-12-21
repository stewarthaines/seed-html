/**
 * Getting a destination reachable again: a new Solid or remoteStorage
 * sign-in, or the device folder's permission re-granted. All need a user
 * gesture, so the surfaces call these from a button. Also forgetting a
 * sign-in when the last destination using it is removed.
 */
import { connectDevice } from './device-upload.js';
import { signInWithSolid, signOutOfSolid } from './solid-auth.js';
import { signInWithRemoteStorage } from './remotestorage-auth.js';
import { forgetToken } from './remotestorage-token.js';
import { updateRemote } from './remotes.js';
import type { RemoteConfig } from './types.js';

/**
 * Sign the destination's account in again. Call it straight from the click:
 * the sign-in window opens before anything is awaited. Signing in as someone
 * else moves the destination to that account.
 */
export async function reconnectSolid(remote: RemoteConfig): Promise<void> {
  if (remote.type !== 'solid') return;
  const account = await signInWithSolid(remote.oidcIssuer);
  if (account.webId !== remote.webId) {
    await updateRemote({ ...remote, webId: account.webId });
  }
}

/**
 * Sign the remoteStorage account in again for the destination's category.
 * Call it straight from the click: the sign-in window opens before anything
 * is awaited.
 */
export async function reconnectRemoteStorage(
  remote: RemoteConfig,
): Promise<void> {
  if (remote.type !== 'remotestorage') return;
  await signInWithRemoteStorage(remote.address, remote.category, {
    address: remote.address,
    storageRoot: remote.storageRoot,
    authUrl: remote.authUrl,
  });
}

/**
 * Forget the sign-in a destination being removed used, unless another of
 * `remaining` uses the same one (two folders on one Solid pod, say). The
 * provider keeps its grant: only this browser's copy goes.
 */
export async function forgetSignIn(
  removed: RemoteConfig,
  remaining: RemoteConfig[],
): Promise<void> {
  if (removed.type === 'solid') {
    const shared = remaining.some(
      (r) =>
        r.type === 'solid' &&
        r.oidcIssuer === removed.oidcIssuer &&
        r.webId === removed.webId,
    );
    if (!shared) await signOutOfSolid(removed);
  } else if (removed.type === 'remotestorage') {
    const shared = remaining.some(
      (r) =>
        r.type === 'remotestorage' &&
        r.address.toLowerCase() === removed.address.toLowerCase() &&
        r.category === removed.category,
    );
    if (!shared) await forgetToken(removed);
  }
}

/** True when the device is reachable again; false when it needs picking anew. */
export async function reconnectDevice(remote: RemoteConfig): Promise<boolean> {
  if (remote.type !== 'device') return false;
  const conn = await connectDevice(remote, { interactive: true });
  return !!conn.handle;
}
