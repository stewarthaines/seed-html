import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { inlineRelay } from './worker-build.js';

const ORIGIN = 'https://app.example';
const PAGE = `${ORIGIN}/plugins/accessible-pdf/plugin.html`;
const source = inlineRelay(
  readFileSync('src/pwa/sw-template.js', 'utf8'),
  readFileSync('src/pwa/book-relay.js', 'utf8')
);

type Keyed = string | { url: string };
const keyOf = (key: Keyed) => (typeof key === 'string' ? key : key.url);

function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  return {
    stores,
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        keys: async () => [...store.keys()].map(url => ({ url })),
        match: async (key: Keyed) => store.get(keyOf(key))?.clone(),
        put: async (key: Keyed, response: Response) => void store.set(keyOf(key), response),
      };
    },
  };
}

/** The worker of one build, run as the browser would, over shared caches. */
function worker(version: string, caches: ReturnType<typeof fakeCaches>, fetch: unknown) {
  const handlers = new Map<string, (event: unknown) => void>();
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    addEventListener: (type: string, handler: (event: unknown) => void) =>
      handlers.set(type, handler),
    clients: { claim: async () => {} },
  };
  new Function('self', 'caches', 'fetch', source.replaceAll('__SW_VERSION__', version))(
    self,
    caches,
    fetch
  );
  return async (type: string, request?: { url: string; method: string; mode: string }) => {
    const waits: Promise<unknown>[] = [];
    let response: Promise<Response> | undefined;
    handlers.get(type)!({
      request,
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
      respondWith: (promise: Promise<Response>) => (response = promise),
    });
    const answered = await response;
    await Promise.all(waits);
    return answered;
  };
}

describe("a plugin's page", () => {
  const open = { url: PAGE, method: 'GET', mode: 'navigate' };
  const redirected = () =>
    Object.defineProperty(new Response('the plugin'), 'redirected', { value: true });

  it('opens offline once used, through the host’s redirect and after an update', async () => {
    const caches = fakeCaches();
    const fetch = vi.fn();
    const first = worker('1', caches, fetch);
    fetch.mockResolvedValueOnce(redirected());
    const online = await first('fetch', open);
    // A frame refuses a response that was redirected.
    expect(online?.redirected).toBe(false);
    expect(await online?.text()).toBe('the plugin');

    fetch.mockRejectedValue(new TypeError('offline'));
    expect(await (await first('fetch', open))?.text()).toBe('the plugin');

    const second = worker('2', caches, fetch);
    await second('activate');
    expect([...caches.stores.keys()]).toEqual(['seed-shell-2']);
    expect(await (await second('fetch', open))?.text()).toBe('the plugin');
  });

  it('is an error offline when it was never used', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('offline'));
    const response = await worker('1', fakeCaches(), fetch)('fetch', open);
    expect(response?.status).toBe(504);
  });
});
