import { describe, it, expect } from 'vitest';
import {
  withExchange,
  withoutDestination,
  type Exchange,
  type ExchangeStore,
} from './exchanges.js';

const sent: Exchange = {
  key: 'Songs-Gorani-2026-12-01.epub',
  direction: 'sent',
  at: '2026-12-20T01:00:00.000Z',
  remoteModified: '2026-12-20T01:00:02.000Z',
  packageModified: 1766192400000,
};
const got: Exchange = {
  key: 'Songs-Gorani-2026-12-01.epub',
  direction: 'got',
  at: '2026-12-21T01:00:00.000Z',
  remoteModified: '2026-12-21T00:30:00.000Z',
};

describe('the exchange record', () => {
  it('keeps one exchange per book and destination, the latest replacing the earlier', () => {
    let store: ExchangeStore = {};
    store = withExchange(store, 'urn:uuid:a', 'gorani', sent);
    store = withExchange(store, 'urn:uuid:a', 'gorani', got);
    expect(store).toEqual({ 'urn:uuid:a': { gorani: got } });
  });

  it('keeps other books and destinations as they were', () => {
    let store: ExchangeStore = withExchange({}, 'urn:uuid:a', 'gorani', sent);
    store = withExchange(store, 'urn:uuid:a', 'r2', got);
    store = withExchange(store, 'urn:uuid:b', 'gorani', got);
    expect(store['urn:uuid:a']).toEqual({ gorani: sent, r2: got });
    expect(store['urn:uuid:b']).toEqual({ gorani: got });
  });

  it('does not change the store it was given', () => {
    const before: ExchangeStore = withExchange(
      {},
      'urn:uuid:a',
      'gorani',
      sent,
    );
    withExchange(before, 'urn:uuid:a', 'gorani', got);
    expect(before['urn:uuid:a'].gorani).toBe(sent);
  });

  it('forgets a removed destination, and a book left with no exchanges', () => {
    let store: ExchangeStore = withExchange({}, 'urn:uuid:a', 'gorani', sent);
    store = withExchange(store, 'urn:uuid:a', 'r2', got);
    store = withExchange(store, 'urn:uuid:b', 'gorani', got);
    expect(withoutDestination(store, 'gorani')).toEqual({
      'urn:uuid:a': { r2: got },
    });
  });
});
