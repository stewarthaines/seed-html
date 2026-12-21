/**
 * The OAuth popup round trip shared by the destinations that sign in: Solid
 * (authorization code, returned in the query) and remoteStorage (implicit
 * grant, token returned in the fragment). The popup lands back on the plugin
 * page, where App.svelte reads the answer with `callbackFrom` and posts it to
 * its opener and on a same-origin BroadcastChannel; the sign-in waiting in
 * the opener takes it with `awaitCallback`.
 */

/**
 * The same-origin BroadcastChannel an OAuth popup also announces its result
 * on (App.svelte), for when the provider's pages have severed the popup's
 * `window.opener`.
 */
export const OAUTH_CHANNEL = 'seedhtml-oauth';

export interface OAuthCallback {
  type: 'oauth-callback';
  state: string;
  /** Authorization code flow (Solid). */
  code?: string;
  /** Implicit grant (remoteStorage). */
  accessToken?: string;
  error?: string;
  errorDescription?: string;
}

/** The plugin page: where a sign-in popup returns. */
export function redirectUri(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

/**
 * The provider's answer in the page's address, if this load is one: a code
 * or error in the query, or a token or error in the fragment. Null for an
 * ordinary load.
 */
export function callbackFrom(search: string, hash: string): OAuthCallback | null {
  const read = (params: URLSearchParams, token: boolean): OAuthCallback | null => {
    const state = params.get('state');
    const answer = token ? params.get('access_token') : params.get('code');
    const error = params.get('error');
    if (!state || (!answer && !error)) return null;
    return {
      type: 'oauth-callback',
      state,
      ...(answer && (token ? { accessToken: answer } : { code: answer })),
      ...(error && { error }),
      ...(params.get('error_description') && {
        errorDescription: params.get('error_description')!,
      }),
    };
  };
  return (
    read(new URLSearchParams(search), false) ??
    read(new URLSearchParams(hash.replace(/^#/, '')), true)
  );
}

/**
 * How long to keep listening once the popup reads as closed. The popup posts
 * its answer and then closes, and in a multi-process browser the close can be
 * seen before the message arrives.
 */
const CLOSED_GRACE_MS = 3000;

/**
 * Resolves with the answer App.svelte relays from the popup for this `state`,
 * by postMessage or the broadcast channel; rejects with the provider's error,
 * or when the popup has closed with no answer.
 */
export function awaitCallback(state: string, popup: Window): Promise<OAuthCallback> {
  return new Promise((resolve, reject) => {
    let channel: BroadcastChannel | undefined;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
      window.removeEventListener('message', onMessage);
      channel?.close();
      clearInterval(watch);
      clearTimeout(giveUp);
    };
    const answer = (data: Partial<OAuthCallback> | undefined) => {
      if (data?.type !== 'oauth-callback' || data.state !== state) return;
      done();
      if (data.error) {
        reject(new Error(String(data.errorDescription || data.error)));
      } else {
        resolve(data as OAuthCallback);
      }
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin === window.location.origin) answer(event.data);
    };
    // A closed popup with no answer, after a grace period: the person gave up.
    const watch = setInterval(() => {
      if (popup.closed && !giveUp) {
        giveUp = setTimeout(() => {
          done();
          reject(new Error('The sign-in window was closed.'));
        }, CLOSED_GRACE_MS);
      }
    }, 500);
    window.addEventListener('message', onMessage);
    try {
      channel = new BroadcastChannel(OAUTH_CHANNEL);
      channel.onmessage = (event) => answer(event.data);
    } catch {
      // no BroadcastChannel: postMessage alone
    }
  });
}
