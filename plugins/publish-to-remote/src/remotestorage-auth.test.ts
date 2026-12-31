import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  authorizationUrl,
  discover,
  parseAddress,
  parseWebFinger,
  signInWithRemoteStorage,
} from './remotestorage-auth.js';
import { getToken, setTokenStore, type TokenStore } from './remotestorage-token.js';

// The shape of 5apps' WebFinger answer (the spike, 2026-12-21).
const JRD = {
  links: [
    {
      rel: 'http://tools.ietf.org/id/draft-dejong-remotestorage',
      href: 'https://storage.5apps.com/author',
      properties: {
        'http://remotestorage.io/spec/version': 'draft-dejong-remotestorage-13',
        'http://tools.ietf.org/html/rfc6749#section-4.2': 'https://5apps.com/rs/oauth/author',
      },
    },
  ],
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
beforeEach(() => {
  setTokenStore(memoryStore());
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  setTokenStore(null);
});

describe('parseAddress', () => {
  it('takes name@host, with or without acct:', () => {
    expect(parseAddress(' author@5apps.com ')).toEqual({
      address: 'author@5apps.com',
      host: '5apps.com',
    });
    expect(parseAddress('acct:a@b.example')?.host).toBe('b.example');
  });

  it('refuses what is not an address', () => {
    expect(parseAddress('author')).toBeNull();
    expect(parseAddress('https://5apps.com/author')).toBeNull();
    expect(parseAddress('a@b@c')).toBeNull();
  });
});

describe('parseWebFinger', () => {
  it('finds the storage root and the authorization URL', () => {
    expect(parseWebFinger(JRD)).toEqual({
      storageRoot: 'https://storage.5apps.com/author',
      authUrl: 'https://5apps.com/rs/oauth/author',
    });
  });

  it('accepts the older relation and property names', () => {
    expect(
      parseWebFinger({
        links: [
          {
            rel: 'remotestorage',
            href: 'https://rs.example/me/',
            properties: { 'auth-endpoint': 'https://rs.example/oauth/me' },
          },
        ],
      }),
    ).toEqual({ storageRoot: 'https://rs.example/me', authUrl: 'https://rs.example/oauth/me' });
  });

  it('is null without a storage link or an authorization URL', () => {
    expect(parseWebFinger({ links: [{ rel: 'http://webfinger.net/rel/avatar', href: 'x' }] })).toBeNull();
    expect(
      parseWebFinger({ links: [{ rel: 'remotestorage', href: 'https://rs.example/me' }] }),
    ).toBeNull();
    expect(parseWebFinger(null)).toBeNull();
  });

  it('is null when either address is not https', () => {
    const answer = (href: string, auth: string) => ({
      links: [{ rel: 'remotestorage', href, properties: { 'auth-endpoint': auth } }],
    });
    const [root, auth] = ['https://rs.example/me', 'https://rs.example/oauth'];
    expect(parseWebFinger(answer(root, auth))).not.toBeNull();
    expect(parseWebFinger(answer('http://rs.example/me', auth))).toBeNull();
    expect(parseWebFinger(answer(root, 'http://rs.example/oauth'))).toBeNull();
    expect(parseWebFinger(answer(root, 'mailto:a@b.example'))).toBeNull();
  });
});

describe('discover', () => {
  it('asks the host WebFinger for the account', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(JRD)));
    await expect(discover('author@5apps.com')).resolves.toEqual({
      address: 'author@5apps.com',
      storageRoot: 'https://storage.5apps.com/author',
      authUrl: 'https://5apps.com/rs/oauth/author',
    });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://5apps.com/.well-known/webfinger?resource=acct%3Aauthor%405apps.com',
    );
  });

  it('says so when the account is not found or not remoteStorage', async () => {
    await expect(discover('nope')).rejects.toThrow(/address like/);
    fetchMock.mockResolvedValue(new Response('', { status: 404 }));
    await expect(discover('a@b.example')).rejects.toThrow(/No remoteStorage account/);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ links: [] })));
    await expect(discover('a@b.example')).rejects.toThrow(/does not offer remoteStorage/);
  });
});

describe('authorizationUrl', () => {
  it('asks for one category read-write, as this origin, back to this page', () => {
    const url = new URL(authorizationUrl('https://5apps.com/rs/oauth/author', 'seedhtml', 'st'));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      redirect_uri: `${window.location.origin}${window.location.pathname}`,
      client_id: window.location.origin,
      scope: 'seedhtml:rw',
      response_type: 'token',
      state: 'st',
    });
  });
});

describe('signInWithRemoteStorage', () => {
  it('opens the popup, signs in and saves the token', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(JRD)));
    const popup = { closed: false, close: vi.fn(), location: { href: 'about:blank' } };
    vi.stubGlobal('open', vi.fn(() => popup));
    const signingIn = signInWithRemoteStorage('author@5apps.com', 'seedhtml');
    await vi.waitFor(() => expect(popup.location.href).toMatch(/^https:\/\/5apps\.com/));
    const state = new URL(popup.location.href).searchParams.get('state');
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'oauth-callback', state, accessToken: 'granted' },
        origin: window.location.origin,
      }),
    );
    await expect(signingIn).resolves.toMatchObject({
      storageRoot: 'https://storage.5apps.com/author',
    });
    expect(await getToken({ address: 'author@5apps.com', category: 'seedhtml' })).toBe('granted');
  });

  it('closes the popup when discovery fails', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 404 }));
    const popup = { closed: false, close: vi.fn(), location: { href: 'about:blank' } };
    vi.stubGlobal('open', vi.fn(() => popup));
    await expect(signInWithRemoteStorage('a@b.example', 'seedhtml')).rejects.toThrow();
    expect(popup.close).toHaveBeenCalled();
  });

  it('closes the popup when a saved authorization address is not https', async () => {
    const popup = { closed: false, close: vi.fn(), location: { href: 'about:blank' } };
    vi.stubGlobal('open', vi.fn(() => popup));
    const known = {
      address: 'a@b.example',
      storageRoot: 'https://rs.example/me',
      authUrl: 'mailto:a@b.example',
    };
    await expect(signInWithRemoteStorage('a@b.example', 'seedhtml', known)).rejects.toThrow(/https/);
    expect(popup.close).toHaveBeenCalled();
    expect(popup.location.href).toBe('about:blank');
  });

  it('fails at once when the popup is blocked', async () => {
    vi.stubGlobal('open', vi.fn(() => null));
    await expect(signInWithRemoteStorage('a@b.example', 'seedhtml')).rejects.toThrow(/blocked/);
  });
});
