import { describe, it, expect, vi, afterEach } from 'vitest';
import { awaitCallback, callbackFrom } from './oauth-channel.js';

describe('callbackFrom', () => {
  it('reads a code from the query (Solid)', () => {
    expect(callbackFrom('?code=c1&state=s1', '')).toEqual({
      type: 'oauth-callback',
      state: 's1',
      code: 'c1',
    });
  });

  it('reads a token from the fragment (remoteStorage)', () => {
    expect(callbackFrom('', '#access_token=t1&token_type=bearer&state=s2')).toEqual({
      type: 'oauth-callback',
      state: 's2',
      accessToken: 't1',
    });
  });

  it('reads a refusal from either place', () => {
    expect(callbackFrom('', '#error=access_denied&state=s3')).toEqual({
      type: 'oauth-callback',
      state: 's3',
      error: 'access_denied',
    });
    expect(
      callbackFrom('?error=access_denied&error_description=No&state=s4', ''),
    ).toEqual({
      type: 'oauth-callback',
      state: 's4',
      error: 'access_denied',
      errorDescription: 'No',
    });
  });

  it('is null for an ordinary load, or an answer without a state', () => {
    expect(callbackFrom('', '')).toBeNull();
    expect(callbackFrom('?surface=send', '#top')).toBeNull();
    expect(callbackFrom('', '#access_token=t1')).toBeNull();
  });
});

describe('awaitCallback', () => {
  afterEach(() => vi.useRealTimers());

  const popup = { closed: false } as unknown as Window;
  const post = (data: unknown) =>
    window.dispatchEvent(
      new MessageEvent('message', { data, origin: window.location.origin }),
    );

  it('resolves with the answer for its state only', async () => {
    const waiting = awaitCallback('mine', popup);
    post({ type: 'oauth-callback', state: 'other', accessToken: 'x' });
    post({ type: 'oauth-callback', state: 'mine', accessToken: 't' });
    await expect(waiting).resolves.toMatchObject({ accessToken: 't' });
  });

  it('ignores another origin', async () => {
    const waiting = awaitCallback('s', popup);
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'oauth-callback', state: 's', accessToken: 'evil' },
        origin: 'https://elsewhere.example',
      }),
    );
    post({ type: 'oauth-callback', state: 's', accessToken: 'good' });
    await expect(waiting).resolves.toMatchObject({ accessToken: 'good' });
  });

  it('rejects with the provider refusal', async () => {
    const waiting = awaitCallback('s', popup);
    post({ type: 'oauth-callback', state: 's', error: 'access_denied' });
    await expect(waiting).rejects.toThrow('access_denied');
  });

  it('rejects when the popup closes with no answer', async () => {
    vi.useFakeTimers();
    const closed = { closed: true } as unknown as Window;
    const waiting = awaitCallback('s', closed);
    const assertion = expect(waiting).rejects.toThrow('closed');
    await vi.advanceTimersByTimeAsync(4000);
    await assertion;
  });
});
