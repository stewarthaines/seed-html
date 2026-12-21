import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./solid-auth.js', () => ({
  signInWithSolid: vi.fn(),
  signOutOfSolid: vi.fn(async () => {}),
}));
vi.mock('./remotestorage-token.js', () => ({
  forgetToken: vi.fn(async () => {}),
}));
vi.mock('./remotestorage-auth.js', () => ({
  signInWithRemoteStorage: vi.fn(async () => ({})),
}));
vi.mock('./remotes.js', () => ({ updateRemote: vi.fn() }));
vi.mock('./device-upload.js', () => ({ connectDevice: vi.fn() }));

import { signOutOfSolid } from './solid-auth.js';
import { forgetToken } from './remotestorage-token.js';
import { signInWithRemoteStorage } from './remotestorage-auth.js';
import { forgetSignIn, reconnectRemoteStorage } from './reconnect.js';
import type { RemoteStorageRemoteConfig, SolidRemoteConfig } from './types.js';

const rs: RemoteStorageRemoteConfig = {
  id: 'rs',
  name: '5apps',
  type: 'remotestorage',
  address: 'author@5apps.com',
  storageRoot: 'https://storage.5apps.com/author',
  authUrl: 'https://5apps.com/rs/oauth/author',
  category: 'seedhtml',
};
const pod: SolidRemoteConfig = {
  id: 'pod',
  name: 'Pod',
  type: 'solid',
  oidcIssuer: 'https://idp.example/',
  webId: 'https://pod.example/me#me',
  containerUrl: 'https://pod.example/books/',
};

beforeEach(() => vi.clearAllMocks());

describe('forgetSignIn', () => {
  it('forgets a remoteStorage token no other destination uses', async () => {
    await forgetSignIn(rs, [pod]);
    expect(forgetToken).toHaveBeenCalledWith(rs);
  });

  it('keeps a token another destination shares', async () => {
    await forgetSignIn(rs, [{ ...rs, id: 'rs2', address: 'AUTHOR@5apps.com' }]);
    expect(forgetToken).not.toHaveBeenCalled();
  });

  it('signs out of a Solid account only when no other folder uses it', async () => {
    await forgetSignIn(pod, [{ ...pod, id: 'pod2', containerUrl: 'https://pod.example/other/' }]);
    expect(signOutOfSolid).not.toHaveBeenCalled();
    await forgetSignIn(pod, [rs]);
    expect(signOutOfSolid).toHaveBeenCalledWith(pod);
  });
});

describe('reconnectRemoteStorage', () => {
  it('signs in again without asking WebFinger', async () => {
    await reconnectRemoteStorage(rs);
    expect(signInWithRemoteStorage).toHaveBeenCalledWith('author@5apps.com', 'seedhtml', {
      address: 'author@5apps.com',
      storageRoot: 'https://storage.5apps.com/author',
      authUrl: 'https://5apps.com/rs/oauth/author',
    });
  });
});
